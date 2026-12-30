public class Demo
{
    static void Example(string command, string raw, string value, bool chat) {
        var a = new CPHInline();
        if (command!=null)a.CPH.input["command"]=command;
        if (raw!=null)a.CPH.input["rawInput"]=raw;
        if (value!=null)a.CPH.input["value"]=value;
        if (chat)a.CPH.input["commandId"]="demo";
        if (!a.Execute()) throw new System.Exception("No relay");
        System.Console.WriteLine(a.CPH.broadcast);
    }
    public static void Main() {
        Example("!octet", "pollNow", null, true);
        Example("!octet", "pollnow", null, true);
        Example("!pollNow", "", null, true);
        Example("!octet", "setFormat list", null, true);
        Example("setFlags", null, "True", false);
        Example("setFlags", null, "False", false);
        Example("setPhase", null, "Top 8", false);
        Example(null, "status", null, false);
    }
}
