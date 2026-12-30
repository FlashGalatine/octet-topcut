// Streamer.bot action "Octet Push". Paste into one Execute C# Code step.
// Compile with the default references. Assign this and "Octet Command" to
// the same blocking queue. Do not attach chat triggers to this action.
//
// The sidecar supplies a serialized octet:update as octetPayload. Keep the
// latest snapshot in the persisted octet.payload global before broadcasting.
// On a scene or dock reconnect the caller omits the payload. Replay the
// stored value or a waiting state. Action errors go to the operator dock.

using System;

public class CPHInline
{
    const string EMPTY_UPDATE = "{\"type\":\"octet:update\",\"tournament\":null,\"format\":\"list\",\"phaseName\":null,\"bracketType\":null,\"showFlags\":true,\"standings\":[],\"sets\":[],\"groups\":[]}";

    public bool Execute()
    {
        try
        {
            string payload;
            if (CPH.TryGetArg("octetPayload", out payload) && !string.IsNullOrWhiteSpace(payload))
            {
                // Sidecar push: cheap sanity check only — the sidecar owns the shape.
                payload = payload.Trim();
                if (!payload.StartsWith("{") || !payload.EndsWith("}"))
                    throw new Exception("octetPayload is not a JSON object");
                CPH.SetGlobalVar("octet.payload", payload, true);
            }
            else
            {
                // Scene connect-sync: replay the persisted payload.
                payload = CPH.GetGlobalVar<string>("octet.payload", true);
                if (string.IsNullOrWhiteSpace(payload)) payload = EMPTY_UPDATE;
            }

            CPH.WebsocketBroadcastJson(payload);
            return true;
        }
        catch (Exception)
        {
            CPH.LogWarn("[Octet Push] Could not store or broadcast the result.");
            try { CPH.WebsocketBroadcastJson("{\"type\":\"octet:error\",\"message\":\"Octet Push failed\"}"); }
            catch (Exception) { /* The broadcaster itself can be unavailable. */ }
            return false;
        }
    }
}
