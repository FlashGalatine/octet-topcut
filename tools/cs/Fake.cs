public class Fake
{
    public System.Collections.Generic.Dictionary<string, string> input = new System.Collections.Generic.Dictionary<string, string>();
    public string memory;
    public string broadcast;
    public bool reject;
    public void LogWarn(string s) {}
    public void LogInfo(string s) {}
    public bool TryGetArg(string key, out string result) {return input.TryGetValue(key, out result);}
    public void WebsocketBroadcastJson(string body) {
        if (reject) {reject = false; throw new System.Exception("synthetic send failure");}
        broadcast = body;
    }
    public void SetGlobalVar(string key, string data, bool p) {memory = data;}
    public T GetGlobalVar<T>(string key, bool p) {return (T)(object)memory;}
}
