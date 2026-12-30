// Optional Streamer.bot action "Octet Sidecar Start". Leave outside the
// blocking queue used by the two Octet bus actions. Set BUNDLE to an absolute
// path for this bot only, install Node 18+ and run npm ci --omit=dev there.
// Configure octet-profile.json in that folder before starting.
//
// In the C# editor add System.dll on the References tab, then compile.
// A typical 64-bit .NET Framework installation has it at
// C:\Windows\Microsoft.NET\Framework64\v4.0.30319\System.dll.
// Run manually off air first. Check octet-sidecar.log and a fresh dock status
// before deciding whether to bind an application-start trigger.

using System;
using System.Diagnostics;
using System.IO;

public class CPHInline
{
    const string BUNDLE = @"";

    bool Fail(string reason)
    {
        CPH.LogWarn("[Octet Sidecar Start] " + reason);
        return false;
    }

    static string FindNode()
    {
        string entries = Environment.GetEnvironmentVariable("PATH") ?? "";
        foreach (string raw in entries.Split(Path.PathSeparator))
        {
            string folder = raw.Trim().Trim('"');
            if (String.IsNullOrEmpty(folder) || !Path.IsPathRooted(folder)) continue;
            string exe = Path.Combine(folder, "node.exe");
            if (File.Exists(exe)) return exe;
        }
        return null;
    }

    public bool Execute()
    {
        try
        {
            if (String.IsNullOrWhiteSpace(BUNDLE) || !Path.IsPathRooted(BUNDLE) || Path.GetPathRoot(BUNDLE).Length < 3)
                return Fail("Set BUNDLE to the absolute folder for this profile, then compile again.");
            if (!Directory.Exists(BUNDLE)) return Fail("The configured folder is missing.");
            foreach (string file in new[] { "octet-sidecar.mjs", "octet-delivery.mjs", "octet-state.mjs", "octet-profile.json" })
                if (!File.Exists(Path.Combine(BUNDLE, file))) return Fail("Missing " + file + ".");
            string ws = Path.Combine(BUNDLE, "node_modules", "ws");
            foreach (string file in new[] { "package.json", "index.js", "wrapper.mjs" })
                if (!File.Exists(Path.Combine(ws, file))) return Fail("Missing ws dependency. Run npm ci --omit=dev in the bundle.");

            string config = Environment.GetEnvironmentVariable("OCTET_CONFIG");
            if (!String.IsNullOrEmpty(config) && (!Path.IsPathRooted(config) ||
                !String.Equals(Path.GetFullPath(config), Path.GetFullPath(Path.Combine(BUNDLE, "config.json")),
                    StringComparison.OrdinalIgnoreCase)))
                return Fail("Remove the conflicting OCTET_CONFIG override before starting.");
            string node = FindNode();
            if (node == null) return Fail("Cannot find node.exe on PATH. Install Node and restart Streamer.bot.");

            var psi = new ProcessStartInfo();
            psi.FileName = node;
            psi.Arguments = "octet-sidecar.mjs";
            psi.WorkingDirectory = BUNDLE;
            // Shell launch avoids passing Streamer.bot server sockets to the child.
            psi.UseShellExecute = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            Process.Start(psi);
            CPH.LogInfo("[Octet Sidecar Start] Launch requested. Check the profile log and dock.");
            return true;
        }
        catch (Exception)
        {
            return Fail("Launch failed. Check the bundle, permissions and Node installation.");
        }
    }
}
