// Streamer.bot action "Octet Command". Paste into one Execute C# Code step.
// Compile with the default references and put this and "Octet Push" in the
// same blocking queue. Leave all triggers disabled until off-air validation.
//
// Explicit dock / Stream Deck arguments use command and value. They may set
// the URL, interval, phase and schedule (setUrl, setInterval, setPhase,
// setAutoSchedule). Only the helper sends __status with a serialized status.
// Optional !octet <name> [value], dedicated !<name> [value] and raw input
// accept start, stop, pollNow, status, setFormat or setFlags. Restrict every
// chat command and alias to broadcaster and moderators in Streamer.bot.

using System;
using System.Text;

public class CPHInline
{
    static readonly string[] ChatCommands = { "start", "stop", "pollNow", "status", "setFormat", "setFlags" };
    static readonly string[] DockCommands = { "setUrl", "setInterval", "setPhase", "setAutoSchedule", "__status" };

    static string Match(string[] choices, string name)
    {
        foreach (string candidate in choices)
            if (String.Equals(candidate, name, StringComparison.OrdinalIgnoreCase)) return candidate;
        return null;
    }

    static string FirstWord(ref string text)
    {
        int i = 0;
        while (i < text.Length && !Char.IsWhiteSpace(text[i])) i++;
        string word = text.Substring(0, i);
        text = text.Substring(i).Trim();
        return word;
    }

    public bool Execute()
    {
        try
        {
            string command, raw;
            object id, supplied;
            CPH.TryGetArg("command", out command);
            CPH.TryGetArg("rawInput", out raw);
            command = (command ?? "").Trim();
            string value = (raw ?? "").Trim();
            bool chat = CPH.TryGetArg("commandId", out id) || command.StartsWith("!");
            if (chat || command.Length == 0)
            {
                // A trigger supplies the matched command, even when its value
                // argument would otherwise shadow rawInput. Refuse unknown names
                // and all reserved commands at this boundary.
                if (command.Length == 0 && !chat) command = FirstWord(ref value);
                if (command.StartsWith("!")) command = command.Substring(1);
                if (String.Equals(command, "octet", StringComparison.OrdinalIgnoreCase))
                    command = FirstWord(ref value);
                command = Match(ChatCommands, command);
                if (command == null)
                {
                    CPH.LogWarn("[Octet Command] Refused unsupported chat or raw command.");
                    return false;
                }
            }
            else
            {
                // Preserve typed Boolean false as a value. Unknown explicit
                // names still reach the helper's dock diagnostic without being logged.
                value = CPH.TryGetArg("value", out supplied)
                    ? Convert.ToString(supplied, System.Globalization.CultureInfo.InvariantCulture) : "";
                command = Match(ChatCommands, command) ?? Match(DockCommands, command) ?? "unknown";
            }

            string json = "{\"type\":\"octet:command\",\"command\":" + JsonStr(command)
                + ",\"value\":" + JsonStr(value) + "}";
            if (command != "status" && command != "__status") CPH.LogInfo("[Octet Command] " + command);
            CPH.WebsocketBroadcastJson(json);
            return true;
        }
        catch (Exception)
        {
            CPH.LogWarn("[Octet Command] Could not relay the command.");
            try { CPH.WebsocketBroadcastJson("{\"type\":\"octet:error\",\"message\":\"Octet Command failed\"}"); }
            catch (Exception) { /* The broadcaster itself can be unavailable. */ }
            return false;
        }
    }

    // Escape quotes, slashes and control characters in the command envelope.
    static string JsonStr(string s)
    {
        if (s == null) return "\"\"";
        var sb = new StringBuilder(s.Length + 2);
        sb.Append('"');
        foreach (char c in s)
        {
            switch (c)
            {
                case '"':  sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        sb.Append('"');
        return sb.ToString();
    }
}
