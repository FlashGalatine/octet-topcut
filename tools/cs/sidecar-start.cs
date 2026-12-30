using System;
using System.Diagnostics;
public class Demo
{
    public static void Main(string[] args)
    {
        var action = new CPHInline();
        bool ok = action.Execute();
        var host = action.CPH;
        if (args[0] != "ok")
        {
            if (ok || host.launch != null || host.warnings.Count != 1 ||
                host.warnings[0].IndexOf(args[0], StringComparison.OrdinalIgnoreCase) < 0 ||
                host.warnings[0].Contains(args[1]))
                throw new Exception("Invalid launcher outcome for " + args[0]);
            return;
        }
        var launch = host.launch;
        if (!ok || host.warnings.Count != 0 || launch == null || !launch.UseShellExecute ||
            launch.WindowStyle != ProcessWindowStyle.Hidden || launch.Arguments != "octet-sidecar.mjs" ||
            launch.WorkingDirectory != args[1] || launch.FileName != args[2])
            throw new Exception("Unexpected launcher options");
    }
}
