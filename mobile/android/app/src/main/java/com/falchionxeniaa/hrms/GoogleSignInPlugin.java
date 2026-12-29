package com.falchionxeniaa.hrms;

import android.content.pm.ApplicationInfo;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Opens the phone's Google account picker and hands back an ID token for the HRMS server to check. */
@CapacitorPlugin(name = "GoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (clientId.isEmpty()) {
            call.reject("Google sign-in is not set up.");
            return;
        }
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).build())
            .build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(),
            request,
            null,
            ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    finish(call, response.getCredential());
                }

                @Override
                public void onError(GetCredentialException error) {
                    explain(error);
                    if (error instanceof GetCredentialCancellationException) {
                        call.resolve(new JSObject().put("cancelled", true));
                    } else {
                        call.reject(error.getType() + ": " + error.getMessage());
                    }
                }
            }
        );
    }

    /** Test builds only: Google reports a wrong set-up as "cancelled", so the reason is put on screen. */
    private void explain(GetCredentialException error) {
        if ((getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        new AlertDialog.Builder(getActivity())
            .setTitle("Google sign-in: test details")
            .setMessage(error.getType() + "\n\n" + error.getMessage())
            .setPositiveButton("OK", null)
            .show();
    }

    private void finish(PluginCall call, Credential credential) {
        if (
            !(credential instanceof CustomCredential) ||
            !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
        ) {
            call.reject("Google returned something other than a sign-in.");
            return;
        }
        String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
        call.resolve(new JSObject().put("credential", token));
    }
}
