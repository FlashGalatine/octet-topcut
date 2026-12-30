using System;
using System.Collections.Generic;
using System.Diagnostics;

public class Fake
{
    public Dictionary<string, object> input = new Dictionary<string, object>();
    public string memory;
    public string broadcast;
    public bool reject;
    public bool alwaysReject;
    public ProcessStartInfo launch;
    public List<string> info = new List<string>();
    public List<string> warnings = new List<string>();

    public void LogWarn(string s) { warnings.Add(s); }
    public void LogInfo(string s) { info.Add(s); }
    public bool TryGetArg<T>(string key, out T result)
    {
        object value;
        if (input.TryGetValue(key, out value) && value is T) {
            result = (T)value;
            return true;
        }
        result = default(T);
        return false;
    }
    public void WebsocketBroadcastJson(string body)
    {
        if (reject || alwaysReject) {
            reject = false;
            throw new Exception("sensitive-fixture");
        }
        broadcast = body;
    }
    public void SetGlobalVar(string key, string data, bool p) { memory = data; }
    public T GetGlobalVar<T>(string key, bool p) { return (T)(object)memory; }
    public void Launch(ProcessStartInfo psi) { launch = psi; }
}
