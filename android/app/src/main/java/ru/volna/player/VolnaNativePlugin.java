package ru.volna.player;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Log;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "VolnaNative",
    permissions = {
        @Permission(alias = "audio", strings = { Manifest.permission.READ_MEDIA_AUDIO }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class VolnaNativePlugin extends Plugin {

    private static final String TAG = "VolnaNative";
    private static final String PREFS_NAME = "volna_state";
    private static final String KEY_STATE = "state_json";
    private static final int MIN_TRACK_DURATION_MS = 30000;
    private static final int MAX_SAF_FILES = 5000;
    private static final int MAX_SAF_DEPTH = 24;
    private static final String[] COVER_EXTENSIONS = { "jpg", "png", "webp", "gif" };

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private MediaController controller;
    private ListenableFuture<MediaController> controllerFuture;

    private final Player.Listener playerListener = new Player.Listener() {
        @Override
        public void onIsPlayingChanged(boolean isPlaying) {
            emitPlaybackState();
        }

        @Override
        public void onPlaybackStateChanged(int playbackState) {
            emitPlaybackState();
        }

        @Override
        public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
            emitPlaybackState();
        }

        @Override
        public void onMediaItemTransition(MediaItem mediaItem, int reason) {
            emitPlaybackState();
        }

        @Override
        public void onRepeatModeChanged(int repeatMode) {
            emitPlaybackState();
        }
    };

    private interface ControllerAction {
        void run(MediaController controller) throws Exception;
    }

    @Override
    public void load() {
        super.load();
        initController();
    }

    private void initController() {
        Context context = getContext();
        if (context == null) return;
        try {
            SessionToken token = new SessionToken(context, new ComponentName(context, PlaybackService.class));
            controllerFuture = new MediaController.Builder(context, token).buildAsync();
            controllerFuture.addListener(() -> {
                try {
                    MediaController c = controllerFuture.get();
                    controller = c;
                    c.addListener(playerListener);
                } catch (Exception e) {
                    Log.e(TAG, "MediaController connection failed", e);
                }
            }, ContextCompat.getMainExecutor(context));
        } catch (Exception e) {
            Log.e(TAG, "Cannot create MediaController", e);
        }
    }

    private void withController(PluginCall call, ControllerAction action) {
        Context context = getContext();
        if (context == null) {
            call.reject("no_context");
            return;
        }
        ContextCompat.getMainExecutor(context).execute(() -> {
            if (controller != null) {
                try {
                    action.run(controller);
                } catch (Exception e) {
                    call.reject("playback_error", e);
                }
                return;
            }
            if (controllerFuture == null) initController();
            if (controllerFuture == null) {
                call.reject("playback_unavailable");
                return;
            }
            controllerFuture.addListener(() -> {
                try {
                    if (controller == null) {
                        controller = controllerFuture.get();
                        controller.addListener(playerListener);
                    }
                    ContextCompat.getMainExecutor(context).execute(() -> {
                        try {
                            action.run(controller);
                        } catch (Exception e) {
                            call.reject("playback_error", e);
                        }
                    });
                } catch (Exception e) {
                    call.reject("playback_unavailable", e);
                }
            }, ContextCompat.getMainExecutor(context));
        });
    }

    @Override
    protected void handleOnDestroy() {
        MediaController c = controller;
        controller = null;
        if (c != null) {
            try {
                c.removeListener(playerListener);
            } catch (Exception ignored) {
            }
        }
        if (controllerFuture != null) {
            try {
                MediaController.releaseFuture(controllerFuture);
            } catch (Exception ignored) {
            }
            controllerFuture = null;
        }
        ioExecutor.shutdown();
        super.handleOnDestroy();
    }

    // ---------------------------------------------------------------------
    // Permissions
    // ---------------------------------------------------------------------

    private void resolveGranted(PluginCall call, boolean granted) {
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    @PluginMethod
    public void hasAudioPermission(PluginCall call) {
        resolveGranted(call, getPermissionState("audio") == PermissionState.GRANTED);
    }

    @PluginMethod
    public void requestAudioPermission(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            resolveGranted(call, true);
            return;
        }
        requestPermissionForAlias("audio", call, "audioPermissionCallback");
    }

    @PermissionCallback
    private void audioPermissionCallback(PluginCall call) {
        resolveGranted(call, getPermissionState("audio") == PermissionState.GRANTED);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            resolveGranted(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        resolveGranted(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            call.reject("no_context");
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", context.getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("settings_failed", e);
        }
    }

    // ---------------------------------------------------------------------
    // SAF folder picker
    // ---------------------------------------------------------------------

    private static String lastPathSegment(String path) {
        if (path == null) return "";
        int end = path.length();
        while (end > 0 && path.charAt(end - 1) == '/') end--;
        int start = path.lastIndexOf('/', end - 1);
        return path.substring(start + 1, end);
    }

    private String folderDisplayName(Context context, Uri treeUri) {
        String docId = "";
        try {
            docId = DocumentsContract.getTreeDocumentId(treeUri);
        } catch (Exception ignored) {
        }
        String fallback = lastPathSegment(docId);
        try {
            Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            String[] projection = { DocumentsContract.Document.COLUMN_DISPLAY_NAME };
            try (Cursor cursor = context.getContentResolver().query(docUri, projection, null, null, null)) {
                if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) {
                    String display = cursor.getString(0);
                    if (display != null && !display.trim().isEmpty()) return display.trim();
                }
            }
        } catch (Exception ignored) {
        }
        return fallback.isEmpty() ? "Папка" : fallback;
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            intent.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
            );
            startActivityForResult(call, intent, "folderPickerResult");
        } catch (Exception e) {
            call.reject("picker_failed", e);
        }
    }

    @ActivityCallback
    private void folderPickerResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Context context = getContext();
        if (context == null) {
            call.reject("no_context");
            return;
        }
        Uri treeUri = data.getData();
        int takeFlags = data.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION;
        if (takeFlags == 0) takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
        try {
            context.getContentResolver().takePersistableUriPermission(treeUri, takeFlags);
        } catch (Exception e) {
            Log.w(TAG, "takePersistableUriPermission failed", e);
            call.reject("folder_permission_failed", e);
            return;
        }
        ret.put("cancelled", false);
        ret.put("uri", treeUri.toString());
        ret.put("name", folderDisplayName(context, treeUri));
        call.resolve(ret);
    }

    @PluginMethod
    public void releaseFolder(PluginCall call) {
        String uriString = call.getString("uri", "");
        if (uriString != null && !uriString.isEmpty()) {
            try {
                getContext()
                    .getContentResolver()
                    .releasePersistableUriPermission(Uri.parse(uriString), Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
            }
        }
        call.resolve();
    }

    // ---------------------------------------------------------------------
    // Library scan (MediaStore + SAF folders)
    // ---------------------------------------------------------------------

    @PluginMethod
    public void scanLibrary(PluginCall call) {
        String mode = call.getString("mode", "device");
        JSArray treeArray = call.getArray("treeUris");
        List<String> treeUris = new ArrayList<>();
        if (treeArray != null) {
            for (int i = 0; i < treeArray.length(); i++) {
                String value = treeArray.optString(i, "");
                if (!value.isEmpty()) treeUris.add(value);
            }
        }
        boolean foldersMode = "folders".equals(mode);
        if (!foldersMode && getPermissionState("audio") != PermissionState.GRANTED) {
            call.reject("permission_denied");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                JSArray rows = foldersMode ? querySafRows(treeUris) : queryAudioRows();
                JSObject result = new JSObject();
                result.put("tracks", rows);
                call.resolve(result);
            } catch (Exception e) {
                Log.e(TAG, "scanLibrary failed", e);
                call.reject("scan_failed", e);
            }
        });
    }

    private boolean isExcludedFolder(String relativePath) {
        if (relativePath == null) return false;
        String path = relativePath.toLowerCase(Locale.ROOT);
        return (
            path.contains("whatsapp audio") ||
            path.contains("/recordings/") ||
            path.startsWith("recordings/") ||
            path.startsWith("ringtones/") ||
            path.startsWith("notifications/") ||
            path.startsWith("alarms/")
        );
    }

    /** Detects the embedded image format by magic bytes; returns null for unsupported data. */
    private static String detectImageExtension(byte[] data) {
        if (data == null || data.length < 3) return null;
        int b0 = data[0] & 0xFF;
        int b1 = data[1] & 0xFF;
        int b2 = data[2] & 0xFF;
        if (b0 == 0xFF && b1 == 0xD8) return "jpg";
        if (b0 == 0x89 && b1 == 0x50 && b2 == 0x4E) return "png";
        if (data.length >= 12 && b0 == 'R' && b1 == 'I' && b2 == 'F' && data[8] == 'W' && data[9] == 'E') return "webp";
        if (b0 == 'G' && b1 == 'I' && b2 == 'F') return "gif";
        return null;
    }

    private static String findExistingCover(File coversDir, String cacheKey, long dateModified, Set<String> usedCovers) {
        String base = "cover_" + cacheKey + "_" + dateModified;
        for (String ext : COVER_EXTENSIONS) {
            File existing = new File(coversDir, base + "." + ext);
            if (existing.exists() && existing.length() > 0) {
                usedCovers.add(existing.getName());
                return existing.getAbsolutePath();
            }
        }
        return "";
    }

    private static String saveCover(byte[] art, File coversDir, String cacheKey, long dateModified, Set<String> usedCovers) {
        if (art == null || art.length == 0) return "";
        String ext = detectImageExtension(art);
        if (ext == null) return "";
        File target = new File(coversDir, "cover_" + cacheKey + "_" + dateModified + "." + ext);
        try (FileOutputStream out = new FileOutputStream(target)) {
            out.write(art);
        } catch (Exception e) {
            return "";
        }
        usedCovers.add(target.getName());
        return target.getAbsolutePath();
    }

    private void pruneCovers(File coversDir, Set<String> usedCovers) {
        File[] cached = coversDir.listFiles();
        if (cached == null) return;
        for (File file : cached) {
            if (file.isFile() && !usedCovers.contains(file.getName())) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    /**
     * Extracts embedded cover art with MediaMetadataRetriever and caches it in
     * cacheDir/covers. Returns an empty string when the file has no artwork.
     */
    private String extractEmbeddedCover(
        Context context,
        File coversDir,
        Uri uri,
        String cacheKey,
        long dateModified,
        Set<String> usedCovers
    ) {
        String existing = findExistingCover(coversDir, cacheKey, dateModified, usedCovers);
        if (!existing.isEmpty()) return existing;
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(context, uri);
            byte[] art = retriever.getEmbeddedPicture();
            return saveCover(art, coversDir, cacheKey, dateModified, usedCovers);
        } catch (Exception e) {
            return "";
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {
            }
        }
    }

    private JSArray queryAudioRows() {
        Context context = getContext();
        ContentResolver resolver = context.getContentResolver();
        File coversDir = new File(context.getCacheDir(), "covers");
        if (!coversDir.exists()) coversDir.mkdirs();
        Set<String> usedCovers = new HashSet<>();
        Uri collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
        String[] projection = {
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.YEAR,
            MediaStore.Audio.Media.DATE_ADDED,
            MediaStore.Audio.Media.DATE_MODIFIED,
            MediaStore.Audio.Media.SIZE,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.RELATIVE_PATH
        };
        String selection = "is_music != 0 AND " + MediaStore.Audio.Media.DURATION + " >= ?";
        String[] selectionArgs = { "30000" };
        String sortOrder = MediaStore.Audio.Media.TITLE + " COLLATE NOCASE ASC";

        JSArray rows = new JSArray();
        try (
            Cursor cursor = resolver.query(collection, projection, selection, selectionArgs, sortOrder)
        ) {
            if (cursor == null) return rows;
            int idxId = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
            int idxTitle = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
            int idxArtist = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
            int idxAlbum = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
            int idxDuration = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
            int idxTrack = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK);
            int idxYear = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR);
            int idxAdded = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED);
            int idxModified = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED);
            int idxSize = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE);
            int idxName = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
            int idxPath = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.RELATIVE_PATH);

            while (cursor.moveToNext()) {
                String relativePath = cursor.isNull(idxPath) ? "" : cursor.getString(idxPath);
                if (isExcludedFolder(relativePath)) continue;

                long id = cursor.getLong(idxId);
                long durationMs = cursor.getLong(idxDuration);
                if (durationMs < MIN_TRACK_DURATION_MS) continue;
                long dateModified = cursor.isNull(idxModified) ? 0 : cursor.getLong(idxModified);

                Uri contentUri = ContentUris.withAppendedId(collection, id);
                String coverPath = extractEmbeddedCover(
                    context,
                    coversDir,
                    contentUri,
                    String.valueOf(id),
                    dateModified,
                    usedCovers
                );

                JSObject row = new JSObject();
                row.put("mediaId", String.valueOf(id));
                row.put("uri", contentUri.toString());
                row.put("displayName", cursor.isNull(idxName) ? "" : cursor.getString(idxName));
                row.put("title", cursor.isNull(idxTitle) ? "" : cursor.getString(idxTitle));
                row.put("artist", cursor.isNull(idxArtist) ? "" : cursor.getString(idxArtist));
                row.put("album", cursor.isNull(idxAlbum) ? "" : cursor.getString(idxAlbum));
                row.put("durationMs", durationMs);
                row.put("trackNo", cursor.isNull(idxTrack) ? 0 : cursor.getInt(idxTrack));
                row.put("year", cursor.isNull(idxYear) ? 0 : cursor.getInt(idxYear));
                row.put("dateAdded", cursor.isNull(idxAdded) ? 0 : cursor.getLong(idxAdded));
                row.put("dateModified", dateModified);
                row.put("size", cursor.isNull(idxSize) ? 0 : cursor.getLong(idxSize));
                row.put("relativePath", relativePath);
                row.put("coverPath", coverPath);
                rows.put(row);
            }
        }

        // Drop cover thumbnails for files that are no longer in the library.
        pruneCovers(coversDir, usedCovers);
        return rows;
    }

    // ---------------------------------------------------------------------
    // SAF tree scan (user-selected folders)
    // ---------------------------------------------------------------------

    private static final class SafDir {

        final String docId;
        final String relativeDir;
        final int depth;

        SafDir(String docId, String relativeDir, int depth) {
            this.docId = docId;
            this.relativeDir = relativeDir;
            this.depth = depth;
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }

    private static long parseLongSafe(String value) {
        if (value == null) return 0L;
        try {
            return Long.parseLong(value.trim());
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    private static int parseLeadingInt(String value, int fallback) {
        if (value == null) return fallback;
        String trimmed = value.trim();
        int slash = trimmed.indexOf('/');
        if (slash >= 0) trimmed = trimmed.substring(0, slash).trim();
        if (trimmed.isEmpty()) return fallback;
        try {
            return Integer.parseInt(trimmed);
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static String shortHash(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-1");
            byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            for (int i = 0; i < 6; i++) {
                out.append(Character.forDigit((bytes[i] >> 4) & 0xF, 16));
                out.append(Character.forDigit(bytes[i] & 0xF, 16));
            }
            return out.toString();
        } catch (Exception e) {
            return Integer.toHexString(value.hashCode());
        }
    }

    private static String relativePathFromDocId(String docId) {
        if (docId == null) return "";
        int colon = docId.indexOf(':');
        String path = colon >= 0 ? docId.substring(colon + 1) : docId;
        while (path.startsWith("/")) path = path.substring(1);
        while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
        return path;
    }

    private static boolean isAudioDocument(String name, String mime) {
        if (mime != null && mime.toLowerCase(Locale.ROOT).startsWith("audio/")) return true;
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        return (
            lower.endsWith(".mp3") ||
            lower.endsWith(".flac") ||
            lower.endsWith(".m4a") ||
            lower.endsWith(".aac") ||
            lower.endsWith(".ogg") ||
            lower.endsWith(".opus") ||
            lower.endsWith(".wav") ||
            lower.endsWith(".wma")
        );
    }

    private JSObject readSafTrack(
        Context context,
        File coversDir,
        Set<String> usedCovers,
        Uri docUri,
        String displayName,
        String relativePath,
        long size,
        long modifiedSec
    ) {
        String cacheKey = "saf_" + shortHash(docUri.toString());
        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
        try {
            retriever.setDataSource(context, docUri);
            long durationMs = parseLongSafe(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
            if (durationMs < MIN_TRACK_DURATION_MS) return null;

            String coverPath = findExistingCover(coversDir, cacheKey, modifiedSec, usedCovers);
            if (coverPath.isEmpty()) {
                byte[] art = retriever.getEmbeddedPicture();
                if (art != null && art.length > 0) {
                    coverPath = saveCover(art, coversDir, cacheKey, modifiedSec, usedCovers);
                }
            }

            JSObject row = new JSObject();
            row.put("mediaId", cacheKey);
            row.put("uri", docUri.toString());
            row.put("displayName", displayName == null ? "" : displayName);
            row.put("title", nullToEmpty(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)));
            row.put("artist", nullToEmpty(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)));
            row.put("album", nullToEmpty(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)));
            row.put("durationMs", durationMs);
            row.put(
                "trackNo",
                parseLeadingInt(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER), 0)
            );
            row.put("year", parseLeadingInt(retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_YEAR), 0));
            row.put("dateAdded", modifiedSec);
            row.put("dateModified", modifiedSec);
            row.put("size", Math.max(0L, size));
            row.put("relativePath", relativePath == null ? "" : relativePath);
            row.put("coverPath", coverPath);
            return row;
        } catch (Exception e) {
            Log.w(TAG, "Cannot read SAF audio " + docUri, e);
            return null;
        } finally {
            try {
                retriever.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void scanSafTree(
        Context context,
        ContentResolver resolver,
        Uri treeUri,
        String rootDocId,
        String basePrefix,
        File coversDir,
        Set<String> usedCovers,
        JSArray rows,
        int[] audioCount
    ) {
        String[] projection = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
        };
        Deque<SafDir> stack = new ArrayDeque<>();
        String rootRel = basePrefix.isEmpty() ? "" : basePrefix + "/";
        stack.push(new SafDir(rootDocId, rootRel, 0));
        Set<String> visitedDirs = new HashSet<>();

        while (!stack.isEmpty()) {
            SafDir dir = stack.pop();
            if (dir.depth > MAX_SAF_DEPTH || !visitedDirs.add(dir.docId)) continue;
            Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, dir.docId);
            List<SafDir> subdirs = new ArrayList<>();
            try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
                if (cursor == null) continue;
                int idxId = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
                int idxName = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
                int idxMime = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_MIME_TYPE);
                int idxSize = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_SIZE);
                int idxModified = cursor.getColumnIndexOrThrow(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                while (cursor.moveToNext()) {
                    String childDocId = cursor.getString(idxId);
                    if (childDocId == null || childDocId.isEmpty()) continue;
                    String name = cursor.isNull(idxName) ? "" : cursor.getString(idxName);
                    String mime = cursor.isNull(idxMime) ? "" : cursor.getString(idxMime);
                    if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                        if (name.startsWith(".")) continue;
                        String childRel = dir.relativeDir + (name.isEmpty() ? "" : name + "/");
                        subdirs.add(new SafDir(childDocId, childRel, dir.depth + 1));
                        continue;
                    }
                    if (name.startsWith(".") || !isAudioDocument(name, mime)) continue;
                    if (audioCount[0] >= MAX_SAF_FILES) break;
                    audioCount[0] += 1;

                    long size = cursor.isNull(idxSize) ? 0L : cursor.getLong(idxSize);
                    if (size > 0 && size < 20000) continue;
                    long modifiedMs = cursor.isNull(idxModified) ? 0L : cursor.getLong(idxModified);
                    long modifiedSec = modifiedMs > 0 ? modifiedMs / 1000 : System.currentTimeMillis() / 1000;
                    Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childDocId);
                    JSObject row = readSafTrack(
                        context,
                        coversDir,
                        usedCovers,
                        docUri,
                        name,
                        dir.relativeDir + name,
                        size,
                        modifiedSec
                    );
                    if (row != null) rows.put(row);
                }
            } catch (Exception e) {
                Log.w(TAG, "SAF query failed for " + dir.docId, e);
            }
            for (SafDir sub : subdirs) stack.push(sub);
        }
    }

    private JSArray querySafRows(List<String> treeUris) {
        JSArray rows = new JSArray();
        Context context = getContext();
        if (context == null) return rows;
        ContentResolver resolver = context.getContentResolver();
        File coversDir = new File(context.getCacheDir(), "covers");
        if (!coversDir.exists()) coversDir.mkdirs();
        Set<String> usedCovers = new HashSet<>();
        int[] audioCount = { 0 };

        for (String uriString : treeUris) {
            Uri treeUri;
            String rootDocId;
            try {
                treeUri = Uri.parse(uriString);
                rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            } catch (Exception e) {
                Log.w(TAG, "Invalid SAF tree uri: " + uriString);
                continue;
            }
            if (rootDocId == null || rootDocId.isEmpty()) continue;
            try {
                scanSafTree(
                    context,
                    resolver,
                    treeUri,
                    rootDocId,
                    relativePathFromDocId(rootDocId),
                    coversDir,
                    usedCovers,
                    rows,
                    audioCount
                );
            } catch (SecurityException e) {
                Log.w(TAG, "SAF tree not accessible: " + uriString);
            } catch (Exception e) {
                Log.w(TAG, "SAF scan failed for tree " + uriString, e);
            }
        }

        pruneCovers(coversDir, usedCovers);
        return rows;
    }

    // ---------------------------------------------------------------------
    // Persisted user state (likes + queue)
    // ---------------------------------------------------------------------

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void loadState(PluginCall call) {
        String json = prefs().getString(KEY_STATE, "");
        JSObject result = new JSObject();
        result.put("json", json == null ? "" : json);
        call.resolve(result);
    }

    @PluginMethod
    public void saveState(PluginCall call) {
        String json = call.getString("json", "");
        prefs().edit().putString(KEY_STATE, json == null ? "" : json).apply();
        call.resolve();
    }

    // ---------------------------------------------------------------------
    // Playback via MediaController -> PlaybackService
    // ---------------------------------------------------------------------

    private static int parseRepeat(String repeat) {
        if ("one".equals(repeat)) return Player.REPEAT_MODE_ONE;
        if ("all".equals(repeat)) return Player.REPEAT_MODE_ALL;
        return Player.REPEAT_MODE_OFF;
    }

    private static String repeatToString(int repeatMode) {
        if (repeatMode == Player.REPEAT_MODE_ONE) return "one";
        if (repeatMode == Player.REPEAT_MODE_ALL) return "all";
        return "off";
    }

    private static List<MediaItem> buildMediaItems(JSONArray arr) throws Exception {
        List<MediaItem> items = new ArrayList<>();
        if (arr == null) return items;
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            String id = o.optString("id", "");
            String uri = o.optString("uri", "");
            if (id.isEmpty() || uri.isEmpty()) continue;
            MediaMetadata metadata = new MediaMetadata.Builder()
                .setTitle(o.optString("title", ""))
                .setArtist(o.optString("artist", ""))
                .setAlbumTitle(o.optString("album", ""))
                .build();
            items.add(
                new MediaItem.Builder().setMediaId(id).setUri(uri).setMediaMetadata(metadata).build()
            );
        }
        return items;
    }

    private JSObject buildState(MediaController c) {
        JSObject state = new JSObject();
        int count = c.getMediaItemCount();
        JSArray ids = new JSArray();
        for (int i = 0; i < count; i++) {
            MediaItem item = c.getMediaItemAt(i);
            ids.put(item.mediaId == null ? "" : item.mediaId);
        }
        int index = count > 0 ? c.getCurrentMediaItemIndex() : -1;
        String currentId = "";
        if (count > 0 && index >= 0 && index < count) {
            String mediaId = c.getMediaItemAt(index).mediaId;
            currentId = mediaId == null ? "" : mediaId;
        }
        long duration = c.getDuration();
        if (duration == C.TIME_UNSET || duration < 0) duration = 0;
        long position = c.getCurrentPosition();
        if (position < 0) position = 0;

        int playbackState = c.getPlaybackState();
        boolean active = c.getPlayWhenReady() && playbackState != Player.STATE_IDLE && playbackState != Player.STATE_ENDED;
        state.put("ids", ids);
        state.put("index", index);
        state.put("currentId", currentId);
        state.put("isPlaying", active);
        state.put("positionMs", position);
        state.put("durationMs", duration);
        state.put("repeat", repeatToString(c.getRepeatMode()));
        state.put("ended", playbackState == Player.STATE_ENDED);
        return state;
    }

    private void emitPlaybackState() {
        MediaController c = controller;
        if (c == null) return;
        try {
            notifyListeners("playbackState", buildState(c), true);
        } catch (Exception e) {
            Log.w(TAG, "notifyListeners failed", e);
        }
    }

    private static int intArg(PluginCall call, String name, int defaultValue) {
        Integer value = call.getInt(name, defaultValue);
        return value == null ? defaultValue : value;
    }

    private static long longArg(PluginCall call, String name, long defaultValue) {
        Long value = call.getLong(name, defaultValue);
        return value == null ? defaultValue : value;
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray arr = call.getArray("items");
        int index = intArg(call, "index", 0);
        boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", false));
        String repeat = call.getString("repeat", "off");
        long positionMs = longArg(call, "positionMs", 0L);

        withController(call, c -> {
            c.setRepeatMode(parseRepeat(repeat));
            List<MediaItem> items = buildMediaItems(arr);
            if (items.isEmpty()) {
                c.stop();
                c.clearMediaItems();
            } else {
                int safeIndex = Math.max(0, Math.min(index, items.size() - 1));
                c.setMediaItems(items, safeIndex, Math.max(0L, positionMs));
                c.prepare();
                if (autoplay) c.play();
                else c.pause();
            }
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void clearQueue(PluginCall call) {
        withController(call, c -> {
            c.stop();
            c.clearMediaItems();
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        withController(call, c -> {
            if (c.getMediaItemCount() == 0) {
                call.resolve(buildState(c));
                return;
            }
            if (c.getPlaybackState() == Player.STATE_ENDED) {
                c.seekTo(c.getCurrentMediaItemIndex(), 0);
            }
            c.play();
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withController(call, c -> {
            c.pause();
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void playIndex(PluginCall call) {
        int index = intArg(call, "index", 0);
        withController(call, c -> {
            int count = c.getMediaItemCount();
            if (count > 0 && index >= 0 && index < count) {
                c.seekTo(index, 0);
                c.play();
            }
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        long positionMs = longArg(call, "positionMs", 0L);
        withController(call, c -> {
            c.seekTo(Math.max(0L, positionMs));
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void setRepeat(PluginCall call) {
        String repeat = call.getString("repeat", "off");
        withController(call, c -> {
            c.setRepeatMode(parseRepeat(repeat));
            call.resolve(buildState(c));
        });
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        withController(call, c -> call.resolve(buildState(c)));
    }

    /** Lightweight snapshot for frequent position polling from the UI. */
    @PluginMethod
    public void getPosition(PluginCall call) {
        withController(call, c -> {
            JSObject state = new JSObject();
            int count = c.getMediaItemCount();
            int index = count > 0 ? c.getCurrentMediaItemIndex() : -1;
            long duration = c.getDuration();
            if (duration == C.TIME_UNSET || duration < 0) duration = 0;
            long position = c.getCurrentPosition();
            if (position < 0) position = 0;
            int playbackState = c.getPlaybackState();
            boolean active = c.getPlayWhenReady() && playbackState != Player.STATE_IDLE && playbackState != Player.STATE_ENDED;
            state.put("index", index);
            state.put("isPlaying", active);
            state.put("positionMs", position);
            state.put("durationMs", duration);
            state.put("ended", playbackState == Player.STATE_ENDED);
            call.resolve(state);
        });
    }
}
