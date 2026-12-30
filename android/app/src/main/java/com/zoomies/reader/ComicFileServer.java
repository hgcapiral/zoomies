package com.zoomies.reader;

import android.content.Context;
import android.content.UriPermission;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import com.github.junrar.exception.RarException;
import java.io.ByteArrayInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.SequenceInputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.Inflater;
import java.util.zip.InflaterInputStream;
import org.json.JSONException;

/**
 * Serves picked comic files to the page, so a comic is read straight from where it is on the
 * phone, a page at a time, instead of being loaded into the WebView's memory:
 *
 *   /_zoomies_/bytes?u=URI&start=S&end=E   bytes [S, E) of the file (all of it without them)
 *   /_zoomies_/entry?u=URI&offset=O&size=N&method=M&type=T
 *       a zip entry's contents: its local header at O says where its N bytes of data start;
 *       M = 0 (stored) or 8 (deflated, inflated here); T = its MIME type
 *   /_zoomies_/rar-list?u=URI            a .cbr's files, as JSON (ComicRar.list)
 *   /_zoomies_/rar-entry?u=URI&i=I&type=T  file I of that list, unpacked (ComicRar.entry)
 *
 * Only files the app was given access to are served: picked this session, kept with lasting
 * access, or in the app's own files folder.
 */
final class ComicFileServer {

    static final String PREFIX = "/_zoomies_/";
    private static final int LOCAL_HEADER = 0x04034b50;
    private static final Set<String> sessionUris = ConcurrentHashMap.newKeySet();

    private ComicFileServer() {}

    /** A file just picked: readable for the rest of the session even without lasting access */
    static void allowForSession(Uri uri) {
        sessionUris.add(uri.toString());
    }

    static boolean canRead(Context context, Uri uri) {
        try (ParcelFileDescriptor fd = context.getContentResolver().openFileDescriptor(uri, "r")) {
            return fd != null;
        } catch (Exception e) {
            return false;
        }
    }

    /** The response for one of this server's URLs, or null to leave the request to Capacitor */
    static WebResourceResponse serve(Context context, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        if (path == null || !path.startsWith(PREFIX)) return null;
        String file = url.getQueryParameter("u");
        if (file == null) return failure(400, "Bad Request");
        Uri uri = Uri.parse(file);
        if (!isAllowed(context, uri)) return failure(403, "Forbidden");
        try {
            switch (path.substring(PREFIX.length())) {
                case "bytes":
                    return bytes(context, uri, url);
                case "entry":
                    return entry(context, uri, url);
                case "rar-list":
                    return ok("application/json", new ByteArrayInputStream(ComicRar.list(context, uri).toString().getBytes("UTF-8")));
                case "rar-entry": {
                    String type = url.getQueryParameter("type");
                    byte[] page = ComicRar.entry(context, uri, (int) longParam(url, "i", -1));
                    return ok(type != null ? type : "application/octet-stream", new ByteArrayInputStream(page));
                }
                default:
                    return failure(404, "Not Found");
            }
        } catch (IOException | RarException | JSONException | RuntimeException e) {
            // A RAR5, damaged or unreadable file: the page falls back to unpacking it itself
            return failure(404, "Not Found");
        }
    }

    private static WebResourceResponse bytes(Context context, Uri uri, Uri url) throws IOException {
        ParcelFileDescriptor fd = open(context, uri);
        long size = fd.getStatSize(); // -1 if unknown
        FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(fd);
        long start = longParam(url, "start", 0);
        long end = longParam(url, "end", size);
        skipTo(in, start);
        return ok("application/octet-stream", new Limited(in, end < 0 ? -1 : end - start));
    }

    private static WebResourceResponse entry(Context context, Uri uri, Uri url) throws IOException {
        long offset = longParam(url, "offset", -1);
        long size = longParam(url, "size", -1);
        long method = longParam(url, "method", 0);
        String type = url.getQueryParameter("type");
        if (offset < 0 || size < 0 || (method != 0 && method != 8)) return failure(400, "Bad Request");

        FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(open(context, uri));
        try {
            skipTo(in, offset);
            ByteBuffer header = ByteBuffer.wrap(readFully(in, 30)).order(ByteOrder.LITTLE_ENDIAN);
            if (header.getInt(0) != LOCAL_HEADER) throw new IOException("Not a zip entry");
            // The local header's name and extra field can differ in length from the central directory's
            skipFully(in, (header.getShort(26) & 0xffff) + (header.getShort(28) & 0xffff));
        } catch (IOException | RuntimeException e) {
            in.close();
            throw e;
        }

        InputStream data = new Limited(in, size);
        if (method == 8) {
            // Raw deflate needs one byte past the end of its data to finish
            Inflater inflater = new Inflater(true);
            data = new InflaterInputStream(new SequenceInputStream(data, new ByteArrayInputStream(new byte[1])), inflater, 64 * 1024) {
                @Override
                public void close() throws IOException {
                    super.close();
                    inflater.end();
                }
            };
        }
        return ok(type != null ? type : "application/octet-stream", data);
    }

    private static boolean isAllowed(Context context, Uri uri) {
        if (sessionUris.contains(uri.toString())) return true;
        if ("file".equals(uri.getScheme())) return isInAppFiles(context, uri);
        for (UriPermission permission : context.getContentResolver().getPersistedUriPermissions()) {
            if (permission.isReadPermission() && permission.getUri().equals(uri)) return true;
        }
        return false;
    }

    private static boolean isInAppFiles(Context context, Uri uri) {
        File folder = context.getExternalFilesDir(null);
        if (folder == null || uri.getPath() == null) return false;
        try {
            return new File(uri.getPath()).getCanonicalPath().startsWith(folder.getCanonicalPath() + File.separator);
        } catch (IOException e) {
            return false;
        }
    }

    private static ParcelFileDescriptor open(Context context, Uri uri) throws FileNotFoundException {
        ParcelFileDescriptor fd = context.getContentResolver().openFileDescriptor(uri, "r");
        if (fd == null) throw new FileNotFoundException(uri.toString());
        return fd;
    }

    /** Seek, or read through to the position when the file can't seek (a provider's pipe) */
    private static void skipTo(FileInputStream in, long position) throws IOException {
        try {
            in.getChannel().position(position);
        } catch (IOException e) {
            skipFully(in, position);
        }
    }

    private static void skipFully(InputStream in, long count) throws IOException {
        while (count > 0) {
            long skipped = in.skip(count);
            if (skipped <= 0) {
                if (in.read() < 0) throw new EOFException();
                skipped = 1;
            }
            count -= skipped;
        }
    }

    private static byte[] readFully(InputStream in, int count) throws IOException {
        byte[] bytes = new byte[count];
        for (int read = 0; read < count;) {
            int n = in.read(bytes, read, count - read);
            if (n < 0) throw new EOFException();
            read += n;
        }
        return bytes;
    }

    private static long longParam(Uri url, String name, long fallback) {
        String value = url.getQueryParameter(name);
        if (value == null) return fallback;
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static Map<String, String> headers() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return headers;
    }

    private static WebResourceResponse ok(String type, InputStream data) {
        return new WebResourceResponse(type, null, 200, "OK", headers(), data);
    }

    private static WebResourceResponse failure(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, headers(), new ByteArrayInputStream(new byte[0]));
    }

    /** At most `length` bytes of a stream (all of it when length is negative) */
    private static final class Limited extends FilterInputStream {

        private long left;

        Limited(InputStream in, long length) {
            super(in);
            left = length < 0 ? Long.MAX_VALUE : length;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(buffer, offset, (int) Math.min(length, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            long skipped = super.skip(Math.min(n, left));
            left -= skipped;
            return skipped;
        }

        @Override
        public int available() throws IOException {
            return (int) Math.min(super.available(), left);
        }
    }
}
