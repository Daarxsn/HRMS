package com.falchionxeniaa.hrms;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleSignInPlugin.class);
        registerPlugin(OpenFilePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        Bridge bridge = getBridge();
        bridge.setWebViewClient(new HrmsWebViewClient(bridge));
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView page = bridge.getWebView();
                    // A sheet or dialog closes first (closeTop in client/src/lib/phone.ts); then pages go back.
                    page.evaluateJavascript("!!(window.closeTop && window.closeTop())", closed -> {
                        if ("true".equals(closed)) return;
                        if (page.canGoBack()) page.goBack();
                        else moveTaskToBack(true);
                    });
                }
            }
        );
    }

    /** Answers the request for Google's web script with the app's own version of it. */
    private static class HrmsWebViewClient extends BridgeWebViewClient {

        private final Bridge bridge;

        HrmsWebViewClient(Bridge bridge) {
            super(bridge);
            this.bridge = bridge;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if ("accounts.google.com".equals(url.getHost()) && "/gsi/client".equals(url.getPath())) {
                try {
                    return new WebResourceResponse(
                        "text/javascript",
                        "utf-8",
                        bridge.getContext().getAssets().open("public/google-sign-in.js")
                    );
                } catch (IOException missing) {
                    throw new IllegalStateException("The sign-in script is not in the app.", missing);
                }
            }
            return super.shouldInterceptRequest(view, request);
        }
    }
}
