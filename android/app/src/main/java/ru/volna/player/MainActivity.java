package ru.volna.player;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(VolnaNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
