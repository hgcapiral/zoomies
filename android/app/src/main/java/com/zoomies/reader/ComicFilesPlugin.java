package com.zoomies.reader;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Comic files on the phone, picked with the system's file picker and kept: Android grants
 * lasting read access to a document opened this way, so a bookmark can reopen its comic after
 * the app restarts without asking for the file again. The pages are then read through
 * {@link ComicFileServer}.
 *
 * From JavaScript (registerPlugin('ComicFiles')):
 *   pick()               -> { uri, name, size } or { cancelled: true }
 *   describe({ uri })    -> { uri, name, size }; rejects if the file can't be read any more
 *   check({ uris })      -> { readable: [boolean] }, one per uri
 *   release({ uri })     -> gives up the lasting access (its bookmark was removed)
 */
@CapacitorPlugin(name = "ComicFiles")
public class ComicFilesPlugin extends Plugin {

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // Android doesn't know the comic types and would grey .cbz / .cbr files out under a filter
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }
        Uri uri = data.getData();
        ComicFileServer.allowForSession(uri);
        try {
            getContext().getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (SecurityException e) {
            // A provider that doesn't offer lasting access: the comic opens now, and its bookmark
            // will ask for the file again after a restart
        }
        JSObject info = describe(uri);
        if (info == null) call.reject("The picked file can't be read");
        else call.resolve(info);
    }

    @PluginMethod
    public void describe(PluginCall call) {
        String uri = call.getString("uri");
        JSObject info = uri == null ? null : describe(Uri.parse(uri));
        if (info == null) call.reject("The file can't be read");
        else call.resolve(info);
    }

    @PluginMethod
    public void check(PluginCall call) {
        JSArray uris = call.getArray("uris", new JSArray());
        JSArray readable = new JSArray();
        for (int i = 0; i < uris.length(); i++) {
            String uri = uris.optString(i, null);
            readable.put(uri != null && ComicFileServer.canRead(getContext(), Uri.parse(uri)));
        }
        JSObject result = new JSObject();
        result.put("readable", readable);
        call.resolve(result);
    }

    @PluginMethod
    public void release(PluginCall call) {
        String uri = call.getString("uri");
        if (uri != null) {
            try {
                getContext().getContentResolver().releasePersistableUriPermission(Uri.parse(uri), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception e) {
                // not held
            }
        }
        call.resolve();
    }

    /** The file's name and size, or null if it can't be read (moved, deleted, access lost) */
    private JSObject describe(Uri uri) {
        if (!ComicFileServer.canRead(getContext(), uri)) return null;
        String name = null;
        long size = -1;
        try (Cursor cursor = getContext().getContentResolver()
                .query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                if (!cursor.isNull(0)) name = cursor.getString(0);
                if (!cursor.isNull(1)) size = cursor.getLong(1);
            }
        } catch (Exception e) {
            // fall back below
        }
        if (size < 0) {
            try (ParcelFileDescriptor fd = getContext().getContentResolver().openFileDescriptor(uri, "r")) {
                if (fd != null) size = fd.getStatSize();
            } catch (Exception e) {
                return null;
            }
        }
        if (name == null) name = uri.getLastPathSegment();
        JSObject info = new JSObject();
        info.put("uri", uri.toString());
        info.put("name", name);
        info.put("size", size);
        return info;
    }
}
