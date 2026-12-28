package dev.osmanjimenez.ritvena;
import android.net.Uri;
public final class OtaQaExportProbe {
  public static Uri take(MainActivity activity){return ((RitvenaExportPlugin)activity.getBridge().getPlugin("RitvenaExport").getInstance()).takeFixtureSavedUri();}
}
