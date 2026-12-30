package com.zoomies.reader;

import android.content.Context;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import com.github.junrar.Archive;
import com.github.junrar.exception.RarException;
import com.github.junrar.io.SeekableReadOnlyByteChannel;
import com.github.junrar.rarfile.FileHeader;
import com.github.junrar.volume.Volume;
import com.github.junrar.volume.VolumeManager;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * A .cbr (RAR4) read like a .cbz: its list of entries, then one page at a time, unpacked
 * straight from the picked file, so opening is instant and nothing else is held in memory.
 * In a RAR that isn't solid, every file is compressed on its own, so a page can be unpacked
 * without the ones before it. (The user's 215 .cbr files were all RAR4 and none solid.)
 * Solid and RAR5 archives aren't read here: the page falls back to unpacking the whole .cbr.
 */
final class ComicRar {

    private ComicRar() {}

    /** { solid, encrypted, entries: [{ i, name, size }] }: the archive's files, folders left out */
    static JSONObject list(Context context, Uri uri) throws IOException, RarException, JSONException {
        try (Archive archive = open(context, uri)) {
            JSONArray entries = new JSONArray();
            List<FileHeader> files = files(archive);
            for (int i = 0; i < files.size(); i++) {
                FileHeader file = files.get(i);
                entries.put(new JSONObject().put("i", i).put("name", file.getFileName()).put("size", file.getFullUnpackSize()));
            }
            return new JSONObject()
                .put("solid", archive.getMainHeader().isSolid())
                .put("encrypted", archive.isEncrypted())
                .put("entries", entries);
        }
    }

    /** Entry i of list(): its unpacked bytes (a page, a few MB) */
    static byte[] entry(Context context, Uri uri, int index) throws IOException, RarException {
        try (Archive archive = open(context, uri)) {
            List<FileHeader> files = files(archive);
            if (index < 0 || index >= files.size()) throw new FileNotFoundException("No entry " + index);
            FileHeader file = files.get(index);
            if (archive.getMainHeader().isSolid() || file.isSolid() || file.isEncrypted()) {
                throw new IOException("Solid or encrypted: unpack the whole archive instead");
            }
            ByteArrayOutputStream bytes = new ByteArrayOutputStream((int) Math.min(Integer.MAX_VALUE - 8, Math.max(0, file.getFullUnpackSize())));
            archive.extractFile(file, bytes);
            return bytes.toByteArray();
        }
    }

    private static List<FileHeader> files(Archive archive) {
        List<FileHeader> files = new ArrayList<>();
        for (FileHeader header : archive.getFileHeaders()) {
            if (!header.isDirectory()) files.add(header);
        }
        return files;
    }

    private static Archive open(Context context, Uri uri) throws IOException, RarException {
        ParcelFileDescriptor fd = context.getContentResolver().openFileDescriptor(uri, "r");
        if (fd == null) throw new FileNotFoundException(uri.toString());
        try {
            return new Archive(new SingleVolume(fd), null, null);
        } catch (IOException | RarException | RuntimeException e) {
            fd.close();
            throw e;
        }
    }

    /** The whole archive is one file (no .r00, .r01 … parts) */
    private static final class SingleVolume implements VolumeManager {

        private final ParcelFileDescriptor fd;

        SingleVolume(ParcelFileDescriptor fd) {
            this.fd = fd;
        }

        @Override
        public Volume nextVolume(Archive archive, Volume last) {
            if (last != null) return null;
            return new Volume() {
                private final DocumentChannel channel = new DocumentChannel(fd);

                @Override
                public SeekableReadOnlyByteChannel getChannel() {
                    return channel;
                }

                @Override
                public long getLength() {
                    return fd.getStatSize();
                }

                @Override
                public Archive getArchive() {
                    return archive;
                }
            };
        }
    }

    /** junrar's view of the picked file: reads and seeks on its file descriptor */
    private static final class DocumentChannel implements SeekableReadOnlyByteChannel {

        private final FileInputStream stream; // closes the file descriptor when it's closed
        private final FileChannel channel;

        DocumentChannel(ParcelFileDescriptor fd) {
            this.stream = new ParcelFileDescriptor.AutoCloseInputStream(fd);
            this.channel = stream.getChannel();
        }

        @Override
        public long getPosition() throws IOException {
            return channel.position();
        }

        @Override
        public void setPosition(long position) throws IOException {
            channel.position(position);
        }

        @Override
        public int read() throws IOException {
            ByteBuffer one = ByteBuffer.allocate(1);
            return channel.read(one) == 1 ? one.get(0) & 0xff : -1;
        }

        @Override
        public int read(byte[] buffer, int offset, int count) throws IOException {
            return channel.read(ByteBuffer.wrap(buffer, offset, count));
        }

        @Override
        public int readFully(byte[] buffer, int count) throws IOException {
            ByteBuffer target = ByteBuffer.wrap(buffer, 0, count);
            while (target.hasRemaining()) {
                if (channel.read(target) < 0) throw new EOFException();
            }
            return count;
        }

        @Override
        public void close() throws IOException {
            stream.close();
        }
    }
}
