package com.planbook.local;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 把 cache/updates 里的安装包以 content:// 暴露给系统安装器。
 * Android 7 以后不允许直接 file:// 交给别的应用，所以自己写一个最小 FileProvider，
 * 只读、只暴露这一个目录，路径里不许出现分隔符。
 */
public class ApkProvider extends ContentProvider {

    public static final String AUTHORITY = "com.planbook.local.apk";

    public static Uri uriFor(File f) {
        return Uri.parse("content://" + AUTHORITY + "/" + f.getName());
    }

    private File fileFor(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || name.length() == 0 || name.contains("/") || name.contains("\\") || name.contains("..")) {
            throw new FileNotFoundException("bad name");
        }
        Context c = getContext();
        if (c == null) throw new FileNotFoundException("no context");
        // 新位置在外部私有目录（用户在文件管理器里能看到），老位置在 cache，两个都试
        java.io.File[] dirs = new java.io.File[]{
                new java.io.File(c.getExternalFilesDir(null), "updates"),
                new java.io.File(c.getFilesDir(), "updates"),
                new java.io.File(c.getCacheDir(), "updates")
        };
        for (java.io.File dir : dirs) {
            java.io.File f = new java.io.File(dir, name);
            if (f.exists()) return f;
        }
        throw new FileNotFoundException(name);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && (mode.contains("w") || mode.contains("+"))) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        File f;
        try {
            f = fileFor(uri);
        } catch (FileNotFoundException e) {
            return null;
        }
        String[] cols = projection != null ? projection
                : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor c = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.SIZE.equals(cols[i])) row[i] = f.length();
            else row[i] = f.getName();
        }
        c.addRow(row);
        return c;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        return 0;
    }
}
