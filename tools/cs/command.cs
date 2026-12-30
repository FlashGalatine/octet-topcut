using System;
public class Demo
{
    static CPHInline Input(string cmd, string raw, object value, object id)
    {
        var action = new CPHInline();
        if (cmd != null) action.CPH.input["command"] = cmd;
        if (raw != null) action.CPH.input["rawInput"] = raw;
        if (value != null) action.CPH.input["value"] = value;
        if (id != null) action.CPH.input["commandId"] = id;
        return action;
    }

    static void Send(CPHInline action, string name, string value)
    {
        if (!action.Execute()) throw new Exception("Refused " + name);
        var host = action.CPH;
        if (host.warnings.Count != 0 || !host.broadcast.Contains("\"command\":\"" + name + "\""))
            throw new Exception("Unexpected command " + name);
        if (!host.broadcast.Contains("\"value\":\"" + value + "\"")) throw new Exception("Wrong value " + name);
        bool quiet = name == "status" || name == "__status";
        if (host.info.Count != (quiet ? 0 : 1)) throw new Exception("Unexpected log count " + name);
        if (String.Join("", host.info).Contains("sensitive-fixture")) throw new Exception("Logged arguments");
        Console.WriteLine(host.broadcast);
    }

    static void Deny(CPHInline action)
    {
        if (action.Execute() || action.CPH.broadcast != null || action.CPH.warnings.Count != 1 ||
            action.CPH.info.Count != 0 || action.CPH.warnings[0].Contains("sensitive-fixture"))
            throw new Exception("Refusal must log once without relaying or printing arguments");
    }

    public static void Main()
    {
        foreach (string cmd in new[] { "start", "stop", "pollNow", "status", "setFormat", "setFlags" })
        {
            string value = cmd == "setFormat" ? "list" : cmd == "setFlags" ? "off" : "";
            foreach (string alias in new[] { cmd.ToLowerInvariant(), cmd.ToUpperInvariant() })
            {
                Send(Input("!OcTeT", " " + alias + " " + value, null, "demo"), cmd, value);
                Send(Input("!" + alias, value, null, Guid.NewGuid()), cmd, value);
                Send(Input(null, alias + "\t" + value, null, null), cmd, value);
            }
        }
        foreach (string cmd in new[] { "__status", "__private", "setUrl", "setPhase", "setInterval",
            "setAutoSchedule", "unknown", "sensitive-fixture" })
        {
            string raw = cmd.ToUpperInvariant() + " sensitive-fixture";
            Deny(Input("!octet", raw, null, Guid.NewGuid()));
            Deny(Input("!" + cmd, "sensitive-fixture", null, "demo"));
            Deny(Input(null, raw, null, null));
            Deny(Input("!" + cmd, "sensitive-fixture", null, null));
        }
        Deny(Input("!octet", " ", null, "demo"));
        Deny(Input(null, " ", null, null));
        Send(Input("setUrl", null, "sensitive-fixture", null), "setUrl", "sensitive-fixture");
        Send(Input("setPhase", null, "Top 8", null), "setPhase", "Top 8");
        Send(Input("setInterval", null, "24000", null), "setInterval", "24000");
        Send(Input("setAutoSchedule", null, false, null), "setAutoSchedule", "False");
        Send(Input("setFlags", null, true, null), "setFlags", "True");
        Send(Input("setFlags", null, false, null), "setFlags", "False");
        Send(Input("__status", null, "{}", null), "__status", "{}");
        var error = Input("setPhase", null, "sensitive-fixture", null);
        error.CPH.reject = true;
        if (error.Execute() || !error.CPH.broadcast.Contains("octet:error") ||
            error.CPH.broadcast.Contains("sensitive-fixture") || error.CPH.warnings.Count != 1 ||
            error.CPH.warnings[0].Contains("sensitive-fixture")) throw new Exception("Failure diagnostics");
        error.CPH.alwaysReject = true;
        if (error.Execute()) throw new Exception("Unavailable broadcaster");
    }
}
