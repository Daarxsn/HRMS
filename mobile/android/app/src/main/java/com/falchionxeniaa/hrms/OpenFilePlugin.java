package com.falchionxeniaa.hrms;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Scanner;

/**
 * Opens a payslip, document or report in the phone's own viewer. Only the last file opened is kept, in
 * the app's private storage; the viewer may read that one file and nothing else.
 */
@CapacitorPlugin(name = "OpenFile")
public class OpenFilePlugin extends Plugin {

    /** Runs before the first page is loaded, so the script is there from the start. */
    @Override
    public void load() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            Logger.warn("This phone's WebView is too old to open files from the HRMS.");
            return;
        }
        Uri site = Uri.parse(getBridge().getAppUrl());
        String origin = site.getScheme() + "://" + site.getEncodedAuthority();
        addScript("open-files.js", origin);
        addScript("phone-feel.js", origin);
    }

    private void addScript(String name, String origin) {
        try (
            InputStream script = getContext().getAssets().open("public/" + name);
            Scanner text = new Scanner(script, StandardCharsets.UTF_8.name()).useDelimiter("\\A")
        ) {
            WebViewCompat.addDocumentStartJavaScript(getBridge().getWebView(), text.next(), Collections.singleton(origin));
        } catch (IOException missing) {
            throw new IllegalStateException(name + " is not in the app.", missing);
        }
    }

    @PluginMethod
    public void open(PluginCall call) {
        String type = call.getString("type", "application/octet-stream");
        Uri address;
        try {
            address = keep(call.getString("name", "document"), call.getString("data", ""));
        } catch (IOException | IllegalArgumentException problem) {
            call.reject("The file could not be saved on this phone.");
            return;
        }
        Intent view = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(address, type)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent share = new Intent(Intent.ACTION_SEND)
            .setType(type)
            .putExtra(Intent.EXTRA_STREAM, address)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        share.setClipData(ClipData.newRawUri("", address));
        try {
            getActivity().startActivity(view);
        } catch (ActivityNotFoundException noViewer) {
            // Nothing on the phone opens this kind of file, so offer to save or send it instead.
            getActivity().startActivity(Intent.createChooser(share, "Save or send this file"));
        }
        call.resolve();
    }

    private Uri keep(String name, String data) throws IOException {
        File folder = new File(getContext().getCacheDir(), "opened");
        File[] earlier = folder.listFiles();
        if (earlier != null) for (File file : earlier) file.delete();
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No room for the file.");
        String safe = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").replaceAll("^\\.+", "");
        if (safe.length() > 100) safe = safe.substring(safe.length() - 100);
        File file = new File(folder, safe.isEmpty() ? "document" : safe);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
        }
        return FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
    }
}
