public class Demo
{
    public static void Main() {
        var a = new CPHInline();
        if (!a.Execute()) throw new System.Exception("empty");
        System.Console.WriteLine(a.CPH.broadcast);
        string body = "{\"type\":\"octet:update\",\"standings\":[],\"sets\":[],\"groups\":[],\"format\":\"list\"}";
        a.CPH.input["octetPayload"]=body;
        if (!a.Execute()||a.CPH.memory!=body||a.CPH.broadcast!=body) throw new System.Exception("store");
        a.CPH.input.Clear();
        if (!a.Execute()||a.CPH.broadcast!=body) throw new System.Exception("replay");
        a.CPH.input["octetPayload"]="bad";
        if (a.Execute()||a.CPH.memory!=body||!a.CPH.broadcast.Contains("octet:error"))
            throw new System.Exception("bad input");
        a.CPH.reject = true;
        string next = body.Replace("list", "bracket");
        a.CPH.input["octetPayload"]=next;
        if (a.Execute()) throw new System.Exception("accepted failed broadcast");
        if (!a.CPH.broadcast.Contains("octet:error")) throw new System.Exception("missing error");
        if (a.CPH.broadcast.Contains("sensitive-fixture") ||
            a.CPH.warnings[a.CPH.warnings.Count - 1].Contains("sensitive-fixture"))
            throw new System.Exception("Exception text exposed");
        a.CPH.input.Clear();
        if (!a.Execute() || a.CPH.broadcast != next) throw new System.Exception("latest replay after failure");
        a.CPH.alwaysReject = true;
        if (a.Execute()) throw new System.Exception("unavailable broadcaster");
        System.Console.WriteLine("PASS");
    }
}
