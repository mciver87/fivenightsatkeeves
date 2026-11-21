$port = 8080
$root = $PSScriptRoot

# Add-Type launches the C# compiler, which fails if this process inherited a huge environment.
$keep = 'Path','PATHEXT','SystemRoot','windir','TEMP','TMP','USERPROFILE','SystemDrive','ComSpec'
Get-ChildItem env: | Where-Object { $keep -notcontains $_.Name -and $_.Value.Length -gt 1000 } | ForEach-Object { Remove-Item "env:$($_.Name)" }

Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

public class LanClient {
  public string Id;
  public string Token = "";
  public string Name = "";
  public string Ip = "";
  public string Status = "lobby";
  public readonly HashSet<string> Rooms = new HashSet<string>();
  public long LastSeen = DateTime.UtcNow.Ticks;
  public TcpClient Tcp;
  public Stream S;
  public readonly object WriteLock = new object();
  public readonly HashSet<string> Links = new HashSet<string>();
}

// Serves the game files and relays multiplayer messages between players over WebSockets.
// Text protocol (client -> server): hello|<wantedId>|<token>|<name>  connect|<id>  msg|<id>|<json>  leave|<id>
// (server -> client): welcome|<id>  taken  conn|<from>  accepted|<from>  nopeer|<id>  msg|<from>|<json>  leave|<from>
// Shared rooms (e.g. the Owner's Cave): room|join|<room>  room|leave|<room>  rmsg|<room>|<json>  ->  rmsg|<room>|<from>|<json>  rleave|<room>|<id>
public static class LanServer {
  static readonly Dictionary<string, LanClient> clients = new Dictionary<string, LanClient>();
  static readonly Dictionary<string, HashSet<LanClient>> RoomMembers = new Dictionary<string, HashSet<LanClient>>();
  static readonly object L = new object();
  static int nextId = 1;
  static string Root;
  static TcpListener listener;

  public static void Start(string root, int port) {
    Root = Path.GetFullPath(root).TrimEnd('\\');
    LoadCreators();
    LoadStatues();
    listener = new TcpListener(IPAddress.Any, port);
    listener.Start();
    TcpListener l1 = listener;
    Thread t = new Thread(() => AcceptLoop(l1, null));
    t.IsBackground = true;
    t.Start();
    Thread hb = new Thread(Heartbeat);
    hb.IsBackground = true;
    hb.Start();
  }

  // Ping everyone every 5s; drop connections that have been silent for 20s (e.g. a laptop that lost Wi-Fi).
  static void Heartbeat() {
    while (true) {
      Thread.Sleep(5000);
      try { // (a problem with one player must never take the whole server down)
        List<LanClient> all;
        lock (L) { all = new List<LanClient>(clients.Values); }
        long now = DateTime.UtcNow.Ticks;
        foreach (LanClient c in all) {
          if (now - Interlocked.Read(ref c.LastSeen) > TimeSpan.FromSeconds(20).Ticks) {
            Console.WriteLine("  ! " + c.Id + " stopped responding");
            try { c.Tcp.Close(); } catch { }
          } else SendFrame(c, 9, new byte[0]);
        }
      } catch (Exception e) { Console.WriteLine("  ! heartbeat hiccup: " + e.Message); }
    }
  }

  // The same game over https (self-signed certificate), so browsers on other devices allow the microphone for voice chat.
  public static void StartSecure(int port, X509Certificate2 cert) {
    TcpListener l2 = new TcpListener(IPAddress.Any, port);
    l2.Start();
    Thread t = new Thread(() => AcceptLoop(l2, cert));
    t.IsBackground = true;
    t.Start();
  }

  static void AcceptLoop(TcpListener lis, X509Certificate2 cert) {
    while (true) {
      try {
        TcpClient c = lis.AcceptTcpClient();
        Thread t = new Thread(() => Handle(c, cert));
        t.IsBackground = true;
        t.Start();
      } catch (Exception e) {
        // Wi-Fi dropping or the PC waking from sleep used to crash the whole server here: now it just keeps listening
        Console.WriteLine("  ! connection hiccup: " + e.Message);
        Thread.Sleep(500);
      }
    }
  }

  static string ReadHead(Stream s) {
    MemoryStream ms = new MemoryStream();
    int last4 = 0;
    while (ms.Length < 16384) {
      int b = s.ReadByte();
      if (b < 0) return null;
      ms.WriteByte((byte)b);
      last4 = (last4 << 8) | b;
      if (last4 == 0x0D0A0D0A) return Encoding.ASCII.GetString(ms.ToArray());
    }
    return null;
  }

  static void Handle(TcpClient tcp, X509Certificate2 cert) {
    try {
      tcp.NoDelay = true;
      string ip = ((IPEndPoint)tcp.Client.RemoteEndPoint).Address.ToString();
      Stream s = tcp.GetStream();
      if (cert != null) {
        SslStream ssl = new SslStream(s, false);
        ssl.AuthenticateAsServer(cert, false, SslProtocols.Tls12, false);
        s = ssl;
      }
      string head = ReadHead(s);
      if (head == null) { tcp.Close(); return; }
      string[] lines = head.Split(new string[] { "\r\n" }, StringSplitOptions.None);
      string[] parts = lines[0].Split(' ');
      if (parts.Length < 2) { tcp.Close(); return; }
      string path = Uri.UnescapeDataString(parts[1].Split('?')[0]);
      Dictionary<string, string> hdr = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
      for (int i = 1; i < lines.Length; i++) {
        int k = lines[i].IndexOf(':');
        if (k > 0) hdr[lines[i].Substring(0, k).Trim()] = lines[i].Substring(k + 1).Trim();
      }
      if (path == "/lan-ws" && hdr.ContainsKey("Sec-WebSocket-Key")) { WsLoop(tcp, s, hdr["Sec-WebSocket-Key"], ip); return; }
      if (path == "/lan-ws") Console.WriteLine("  ! " + ip + " tried to connect without WebSocket support (blocked by antivirus/proxy?)");
      if (path == "/lan-hosts") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(HostsJson())); tcp.Close(); return; }
      if (path == "/lan-version") {
        long ticks = 0;
        try { ticks = File.GetLastWriteTimeUtc(Path.Combine(Root, "index.html")).Ticks; } catch { }
        Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes("{\"v\":\"" + ticks + "\"}")); tcp.Close(); return;
      }
      if (path == "/lan-stats") { LogStats(parts[1], ip); Respond(s, "204 No Content", "text/plain", new byte[0]); tcp.Close(); return; }
      if (path == "/lan-creators") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(CreatorsRequest(parts[1]))); tcp.Close(); return; }
      if (path == "/lan-friends") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(FriendsRequest(parts[1]))); tcp.Close(); return; }
      if (path == "/lan-prizes") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(PrizesRequest(parts[1]))); tcp.Close(); return; }
      if (path == "/lan-statues") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(StatuesRequest(parts[1]))); tcp.Close(); return; }
      if (path == "/woods-save") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(WoodsSave(parts[1]))); tcp.Close(); return; }
      if (path == "/story-save") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(WoodsSave(parts[1], "story-save"))); tcp.Close(); return; }
      if (path == "/story-best") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(WoodsSave(parts[1], "story-best"))); tcp.Close(); return; } // (the story with the most progress: a brand-new story can't wipe it out)
      if (path == "/lan-update") { Respond(s, "200 OK", "application/json", Encoding.UTF8.GetBytes(UpdateRequest(parts[1]))); tcp.Close(); return; }
      if (path == "/") path = "/index.html";
      string full = Path.GetFullPath(Path.Combine(Root, path.TrimStart('/').Replace('/', '\\')));
      if (full.StartsWith(Root + "\\", StringComparison.OrdinalIgnoreCase) && File.Exists(full)) {
        Respond(s, "200 OK", ContentType(full), File.ReadAllBytes(full));
        Console.WriteLine("  " + ip + " loaded " + path);
      } else {
        Respond(s, "404 Not Found", "text/plain", Encoding.UTF8.GetBytes("Not found"));
      }
      tcp.Close();
    } catch { try { tcp.Close(); } catch { } }
  }

  static string ContentType(string f) {
    switch (Path.GetExtension(f).ToLowerInvariant()) {
      case ".html": return "text/html; charset=utf-8";
      case ".js": return "application/javascript";
      case ".css": return "text/css";
      case ".json": return "application/json";
      case ".png": return "image/png";
      case ".jpg": case ".jpeg": return "image/jpeg";
      case ".mp3": return "audio/mpeg";
      case ".wav": return "audio/wav";
      default: return "application/octet-stream";
    }
  }

  static void Respond(Stream s, string status, string type, byte[] body) {
    byte[] h = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.Length + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n");
    s.Write(h, 0, h.Length);
    s.Write(body, 0, body.Length);
  }

  static string Esc(string v) {
    StringBuilder sb = new StringBuilder();
    foreach (char ch in v) {
      if (ch == '"' || ch == '\\') { sb.Append('\\'); sb.Append(ch); }
      else if (ch < 32) sb.Append(' ');
      else sb.Append(ch);
    }
    return sb.ToString();
  }

  // Content creators chosen by the owner (KEEVE), saved to creators.txt next to the game.
  // Each line is "Name" or "Name|ability,ability" (abilities the owner gave them, like speed or bigblue).
  static readonly List<string> Creators = new List<string>();
  static readonly Dictionary<string, List<string>> Abilities = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
  // Built-in powers. The owner can also make up their own ability names: those are saved as "c:<power>:<name>".
  static readonly string[] KnownAbilities = { "bigblue", "invisible", "speed", "health", "stamina", "tokens", "giant", "tiny", "glow", "scare", "shield", "nightvision" };
  static string CreatorsFile;

  static void LoadCreators() {
    CreatorsFile = Path.Combine(Root, "creators.txt");
    Creators.Clear(); Abilities.Clear();
    try {
      if (File.Exists(CreatorsFile)) foreach (string l in File.ReadAllLines(CreatorsFile)) {
        string[] p = l.Split('|');
        string n = CleanName(p[0]); if (n == "") continue;
        Creators.Add(n);
        if (p.Length > 1) foreach (string a in p[1].Split(',')) AddAbility(n, a);
      }
    } catch { }
  }
  static void AddAbility(string name, string ab) {
    ab = (ab ?? "").Trim();
    if (ab.StartsWith("c:", StringComparison.OrdinalIgnoreCase)) {
      // a made-up ability: c:<power>:<the owner's name for it>
      string[] p = ab.Split(new char[] { ':' }, 3);
      if (p.Length < 3) return;
      string power = p[1].Trim().ToLowerInvariant();
      if (Array.IndexOf(KnownAbilities, power) < 0) return;
      StringBuilder lb = new StringBuilder();
      foreach (char ch in p[2]) if (ch >= 32 && ch != '|' && ch != ',' && ch != '"' && ch != '\\' && ch != '<' && ch != '>' && ch != ':') lb.Append(ch);
      string label = lb.ToString().Trim(); if (label.Length > 24) label = label.Substring(0, 24);
      if (label == "") return;
      ab = "c:" + power + ":" + label;
    } else {
      ab = ab.ToLowerInvariant();
      if (Array.IndexOf(KnownAbilities, ab) < 0) return;
    }
    List<string> l; if (!Abilities.TryGetValue(name, out l)) { l = new List<string>(); Abilities[name] = l; }
    if (!l.Contains(ab)) l.Add(ab);
  }
  static void SaveCreators() {
    List<string> lines = new List<string>();
    foreach (string c in Creators) { List<string> l; lines.Add(Abilities.TryGetValue(c, out l) && l.Count > 0 ? c + "|" + string.Join(",", l.ToArray()) : c); }
    try { File.WriteAllLines(CreatorsFile, lines.ToArray()); } catch { }
  }

  static string CleanName(string n) {
    StringBuilder sb = new StringBuilder();
    foreach (char ch in (n ?? "").Trim()) if (ch >= 32 && ch != '|' && ch != '"' && ch != '\\' && ch != '<' && ch != '>') sb.Append(ch);
    string r = sb.ToString().Trim();
    return r.Length > 16 ? r.Substring(0, 16) : r;
  }

  // Woods Tycoon progress, kept on this PC so it follows the player to every computer on the Wi-Fi.
  // Saved to woods-save.txt next to the game (an older copy, up to 10 minutes behind, stays in woods-save-old.txt just in case).
  static readonly object WSL = new object();
  static double JNum(string json, string key) {
    int i = json.IndexOf("\"" + key + "\":"); if (i < 0) return 0;
    i += key.Length + 3; int j = i; while (j < json.Length && "-0123456789.".IndexOf(json[j]) >= 0) j++;
    double v; return double.TryParse(json.Substring(i, j - i), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v) ? v : 0;
  }
  // how far along a Story Mode save is (the same sum the game uses)
  static double StoryProgress(string j) {
    double cap = JNum(j, "carryCap"); if (cap == 0) cap = 10;
    return JNum(j, "level") * 1e9 + (j.Contains("\"cashier\":true") ? 1e8 : 0) + JNum(j, "stocker") * 5e7 + JNum(j, "sign") * 2e7 + cap * 1e5 + JNum(j, "money");
  }
  // (Story Mode uses the same thing with story-save.txt)
  static string WoodsSave(string target) { return WoodsSave(target, "woods-save"); }
  static string WoodsSave(string target, string name) {
    Dictionary<string, string> q = Query(target);
    string file = Path.Combine(Root, name + ".txt");
    string put;
    lock (WSL) {
      try {
        if (q.TryGetValue("put", out put)) {
          if (!put.StartsWith("{") || put.Length > 20000) return "{\"ok\":false}";
          // the best story only ever gets better (or starts over on purpose with "Start the story over")
          if (name == "story-best" && File.Exists(file)) {
            string cur = File.ReadAllText(file, Encoding.UTF8);
            bool startOver = JNum(put, "fresh") > 0 && JNum(put, "fresh") > JNum(cur, "t");
            if (!startOver && StoryProgress(put) < StoryProgress(cur)) return "{\"ok\":false,\"kept\":true}";
          }
          string old = Path.Combine(Root, name + "-old.txt");
          if (File.Exists(file) && (!File.Exists(old) || (DateTime.UtcNow - File.GetLastWriteTimeUtc(old)).TotalMinutes > 10)) File.Copy(file, old, true);
          File.WriteAllText(file, put, new UTF8Encoding(false));
          return "{\"ok\":true}";
        }
        if (File.Exists(file)) return File.ReadAllText(file, Encoding.UTF8);
      } catch (Exception e) { Console.WriteLine("  ! couldn't use the Woods Tycoon save: " + e.Message); }
      return "null";
    }
  }

  static Dictionary<string, string> Query(string target) {
    Dictionary<string, string> d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    int q = target.IndexOf('?');
    if (q < 0) return d;
    foreach (string kv in target.Substring(q + 1).Split('&')) {
      int e = kv.IndexOf('=');
      if (e > 0) d[kv.Substring(0, e)] = Uri.UnescapeDataString(kv.Substring(e + 1).Replace('+', ' '));
    }
    return d;
  }

  // The owner's "Make an update": a made-up update name (like "Winter Update") that every player's game
  // turns into decorations for the title screen and the pizzeria. Saved to update.txt next to the game.
  // update.txt holds: line 1 "R" (released) or "E" (ended), line 2 the update name, line 3 the owner's outfit,
  // and for an ended update line 4 the top 3 mini Keevy statue collectors (as JSON) for the goodbye video.
  static string CleanCostume(string c0) {
    string costume = "";
    foreach (char ch in (c0 ?? "")) if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) costume += ch;
    return costume.Length > 30 ? costume.Substring(0, 30) : costume;
  }
  static string UpdateRequest(string target) {
    Dictionary<string, string> q = Query(target);
    string owner, v, c0;
    bool isOwner = q.TryGetValue("owner", out owner) && owner.Trim().ToUpperInvariant() == "KEEVE";
    string file = Path.Combine(Root, "update.txt");
    lock (L) {
      string[] cur0 = new string[0];
      try { if (File.Exists(file)) cur0 = File.ReadAllText(file, Encoding.UTF8).Split('\n'); } catch { }
      bool live = cur0.Length > 1 && cur0[0].Trim() == "R";
      bool takeDown = isOwner && (q.ContainsKey("clear") || (q.TryGetValue("set", out v) && v.Trim() == ""));
      if (isOwner && !takeDown && q.TryGetValue("set", out v)) {
        StringBuilder sb = new StringBuilder();
        foreach (char ch in v) if (ch >= 32 && ch != '\r' && ch != '\n') sb.Append(ch);
        string name = sb.ToString().Trim(); if (name.Length > 60) name = name.Substring(0, 60);
        // the outfit the owner had on, so the announcement video shows them in it
        string costume = q.TryGetValue("costume", out c0) ? CleanCostume(c0) : "";
        try { File.WriteAllText(file, "R\n" + name + "\n" + costume, new UTF8Encoding(false)); } catch { }
        StatueIds.Clear(); StatueCostume.Clear(); SaveStatues(); // a fresh statue hunt
        Console.WriteLine("  * The owner made an update: " + name);
      } else if (takeDown) {
        if (live) {
          // the goodbye video announces the top 3 statue collectors
          string costume = q.TryGetValue("costume", out c0) ? CleanCostume(c0) : (cur0.Length > 2 ? cur0[2].Trim() : "");
          try { File.WriteAllText(file, "E\n" + cur0[1].Trim() + "\n" + costume + "\n" + TopStatuesJson(3), new UTF8Encoding(false)); } catch { }
          AwardPrizes();
        } else { try { File.Delete(file); } catch { } }
        Console.WriteLine("  * The owner took the update down");
      }
      string mode = "", nm = "", cos = "", top = "[]"; long ver = 0;
      try {
        if (File.Exists(file)) {
          string[] l = File.ReadAllText(file, Encoding.UTF8).Split('\n');
          if (l[0].Trim() == "R" || l[0].Trim() == "E") { mode = l[0].Trim(); nm = l.Length > 1 ? l[1].Trim() : ""; cos = l.Length > 2 ? l[2].Trim() : ""; if (l.Length > 3 && l[3].Trim().StartsWith("[")) top = l[3].Trim(); }
          else { mode = "R"; nm = l[0].Trim(); cos = l.Length > 1 ? l[1].Trim() : ""; } // older save
          ver = File.GetLastWriteTimeUtc(file).Ticks; // changes every release, so re-releasing announces again
        }
      } catch { }
      return "{\"name\":\"" + Esc(mode == "R" ? nm : "") + "\",\"ended\":\"" + Esc(mode == "E" ? nm : "") + "\",\"costume\":\"" + Esc(cos) + "\",\"v\":\"" + ver + "\",\"top\":" + (mode == "E" ? top : "[]") + "}";
    }
  }

  // Mini Keevy statues hidden around the pizzeria during an update: who found which ones (saved to statues.txt)
  static readonly Dictionary<string, HashSet<string>> StatueIds = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
  static readonly Dictionary<string, string> StatueCostume = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
  static string StatuesFile() { return Path.Combine(Root, "statues.txt"); }
  static void LoadStatues() {
    StatueIds.Clear(); StatueCostume.Clear();
    try {
      if (File.Exists(StatuesFile())) foreach (string l in File.ReadAllLines(StatuesFile())) {
        string[] p = l.Split('|'); if (p.Length < 3) continue;
        string n = CleanName(p[0]); if (n == "") continue;
        StatueCostume[n] = CleanCostume(p[1]);
        HashSet<string> s = new HashSet<string>(); foreach (string id in p[2].Split(',')) if (id.Trim() != "") s.Add(id.Trim());
        StatueIds[n] = s;
      }
    } catch { }
  }
  static void SaveStatues() {
    List<string> lines = new List<string>();
    foreach (KeyValuePair<string, HashSet<string>> kv in StatueIds) {
      string c; StatueCostume.TryGetValue(kv.Key, out c);
      lines.Add(kv.Key + "|" + (c ?? "") + "|" + string.Join(",", new List<string>(kv.Value).ToArray()));
    }
    try { File.WriteAllLines(StatuesFile(), lines.ToArray()); } catch { }
  }
  static string TopStatuesJson(int max) {
    List<KeyValuePair<string, HashSet<string>>> l = new List<KeyValuePair<string, HashSet<string>>>(StatueIds);
    l.Sort((a, b) => b.Value.Count.CompareTo(a.Value.Count));
    StringBuilder sb = new StringBuilder("["); int i = 0;
    foreach (KeyValuePair<string, HashSet<string>> kv in l) {
      if (kv.Value.Count == 0) continue; if (i >= max) break;
      if (i > 0) sb.Append(",");
      string c; StatueCostume.TryGetValue(kv.Key, out c);
      sb.Append("{\"name\":\"" + Esc(kv.Key) + "\",\"n\":" + kv.Value.Count + ",\"costume\":\"" + Esc(c ?? "") + "\"}");
      i++;
    }
    return sb.Append("]").ToString();
  }
  // Prizes for the top 3 statue collectors, saved in prizes.txt as "name|prize|until":
  // 1st = rocket boosts, 2nd = the Little Keevy plush, 3rd = a one-day pass to the Owner's Cave (until = unix ms)
  static string PrizesFile() { return Path.Combine(Root, "prizes.txt"); }
  static List<string[]> LoadPrizes() {
    List<string[]> l = new List<string[]>();
    try { if (File.Exists(PrizesFile())) foreach (string s in File.ReadAllLines(PrizesFile())) { string[] p = s.Split('|'); if (p.Length >= 3) l.Add(p); } } catch { }
    return l;
  }
  static void AwardPrizes() {
    List<KeyValuePair<string, HashSet<string>>> top = new List<KeyValuePair<string, HashSet<string>>>(StatueIds);
    top.RemoveAll(kv => kv.Value.Count == 0);
    top.Sort((a, b) => b.Value.Count.CompareTo(a.Value.Count));
    string[] prize = { "rocket", "plush", "cave" };
    List<string[]> all = LoadPrizes();
    long dayLater = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds + 24L * 3600 * 1000;
    for (int i = 0; i < top.Count && i < 3; i++) {
      all.Add(new string[] { top[i].Key, prize[i], i == 2 ? dayLater.ToString() : "0" });
      Console.WriteLine("  * " + top[i].Key + " won " + prize[i]);
    }
    List<string> lines = new List<string>(); foreach (string[] p in all) lines.Add(string.Join("|", p));
    try { File.WriteAllLines(PrizesFile(), lines.ToArray()); } catch { }
  }
  static string PrizesRequest(string target) {
    Dictionary<string, string> q = Query(target);
    string n; bool rocket = false, plush = false; long cave = 0;
    if (q.TryGetValue("name", out n)) {
      n = CleanName(n);
      lock (L) foreach (string[] p in LoadPrizes()) {
        if (!p[0].Equals(n, StringComparison.OrdinalIgnoreCase)) continue;
        if (p[1] == "rocket") rocket = true; else if (p[1] == "plush") plush = true;
        else if (p[1] == "cave") { long u; if (long.TryParse(p[2], out u) && u > cave) cave = u; }
      }
    }
    return "{\"rocket\":" + (rocket ? "true" : "false") + ",\"plush\":" + (plush ? "true" : "false") + ",\"caveUntil\":" + cave + "}";
  }
  static string StatuesRequest(string target) {
    Dictionary<string, string> q = Query(target);
    string n, id, c;
    lock (L) {
      int mine = 0;
      if (q.TryGetValue("name", out n)) {
        n = CleanName(n);
        if (n != "" && q.TryGetValue("got", out id) && id.Trim().Length > 0 && id.Trim().Length < 12) {
          HashSet<string> s; if (!StatueIds.TryGetValue(n, out s)) { s = new HashSet<string>(); StatueIds[n] = s; }
          if (s.Add(id.Trim())) { if (q.TryGetValue("costume", out c)) StatueCostume[n] = CleanCostume(c); SaveStatues(); Console.WriteLine("  * " + n + " found a mini Keevy statue (" + s.Count + ")"); }
        }
        HashSet<string> ms; if (n != "" && StatueIds.TryGetValue(n, out ms)) mine = ms.Count;
      }
      return "{\"mine\":" + mine + ",\"top\":" + TopStatuesJson(10) + "}";
    }
  }

  static string CreatorsRequest(string target) {
    Dictionary<string, string> q = Query(target);
    string owner;
    bool isOwner = q.TryGetValue("owner", out owner) && owner.Trim().ToUpperInvariant() == "KEEVE";
    lock (L) {
      string nm;
      bool changed = false;
      if (isOwner && q.TryGetValue("add", out nm)) {
        nm = CleanName(nm);
        if (nm != "" && nm.ToUpperInvariant() != "KEEVE") {
          string existing = Creators.Find(x => x.Equals(nm, StringComparison.OrdinalIgnoreCase));
          if (existing == null) { Creators.Add(nm); existing = nm; changed = true; Console.WriteLine("  * " + nm + " is now a CONTENT CREATOR"); }
          string abs;
          if (q.TryGetValue("abilities", out abs)) foreach (string a in abs.Split(',')) {
            int before = Abilities.ContainsKey(existing) ? Abilities[existing].Count : 0;
            AddAbility(existing, a);
            if ((Abilities.ContainsKey(existing) ? Abilities[existing].Count : 0) > before) { changed = true; Console.WriteLine("  * " + existing + " got the ability: " + a.Trim()); }
          }
        }
      }
      if (isOwner && q.TryGetValue("remove", out nm)) {
        nm = nm.Trim();
        if (Creators.RemoveAll(x => x.Equals(nm, StringComparison.OrdinalIgnoreCase)) > 0) { Abilities.Remove(nm); changed = true; Console.WriteLine("  * " + nm + " is no longer a content creator"); }
      }
      if (changed) SaveCreators();
      // {"list":["Name",...],"abilities":{"Name":["speed",...]}}
      StringBuilder sb = new StringBuilder("{\"list\":[");
      for (int i = 0; i < Creators.Count; i++) { if (i > 0) sb.Append(','); sb.Append("\"" + Esc(Creators[i]) + "\""); }
      sb.Append("],\"abilities\":{");
      bool first = true;
      foreach (string c in Creators) {
        List<string> l; if (!Abilities.TryGetValue(c, out l) || l.Count == 0) continue;
        if (!first) sb.Append(','); first = false;
        sb.Append("\"" + Esc(c) + "\":[");
        for (int i = 0; i < l.Count; i++) { if (i > 0) sb.Append(','); sb.Append("\"" + Esc(l[i]) + "\""); }
        sb.Append(']');
      }
      return sb.Append("}}").ToString();
    }
  }

  // Each game reports its frame rate and graphics setup every 10 seconds, to help track down slow computers
  static void LogStats(string target, string ip) {
    Dictionary<string, string> q = Query(target);
    Func<string, int, string> get = (k, max) => {
      string raw;
      if (!q.TryGetValue(k, out raw)) return "?";
      StringBuilder sb = new StringBuilder();
      foreach (char ch in raw) if (ch >= 32 && ch < 127) sb.Append(ch);
      string r = sb.ToString().Trim();
      return r.Length > max ? r.Substring(0, max) : r;
    };
    Console.WriteLine("  [perf] " + get("name", 16) + " @ " + ip + ": " + get("fps", 4) + " fps (" + get("where", 8) + ") | " + get("gpu", 60) +
      " | " + get("browser", 16) + " | screen " + get("w", 5) + "x" + get("h", 5) + " dpr " + get("dpr", 4) + " drawn at " + get("pr", 4) + "x | graphics " + get("mode", 5) + " level " + get("level", 2) + " | " + get("cpu", 3) + " cores");
  }

  // 👥 Friends: invites and friendships, saved in friends.txt ("F|a|b" = friends, "I|from|to" = an invite waiting for an answer)
  static readonly object FL = new object();
  static List<string[]> LoadFriends() {
    List<string[]> l = new List<string[]>();
    try { foreach (string line in File.ReadAllLines(Path.Combine(Root, "friends.txt"))) { string[] p = line.Split('|'); if (p.Length == 3) l.Add(p); } } catch { }
    return l;
  }
  static void SaveFriends(List<string[]> l) {
    List<string> lines = new List<string>();foreach (string[] p in l) lines.Add(string.Join("|", p));
    try { File.WriteAllLines(Path.Combine(Root, "friends.txt"), lines.ToArray()); } catch { }
  }
  static bool Same(string a, string b) { return a.Equals(b, StringComparison.OrdinalIgnoreCase); }
  static string FriendsRequest(string target) {
    Dictionary<string, string> q = Query(target);
    string me; if (!q.TryGetValue("name", out me)) return "{}";
    me = CleanName(me); if (me == "" || Same(me, "Guard")) return "{\"friends\":[],\"incoming\":[],\"outgoing\":[]}";
    string who; string msg = "";
    lock (FL) {
      List<string[]> l = LoadFriends();
      Func<string, string, bool> areFriends = (a, b) => l.Exists(p => p[0] == "F" && ((Same(p[1], a) && Same(p[2], b)) || (Same(p[1], b) && Same(p[2], a))));
      bool changed = false;
      if (q.TryGetValue("invite", out who) && (who = CleanName(who)) != "" && !Same(who, me) && !Same(who, "Guard")) {
        if (areFriends(me, who)) msg = "already";
        else if (l.Exists(p => p[0] == "I" && Same(p[1], who) && Same(p[2], me))) { // they already invited me: we're friends now
          l.RemoveAll(p => p[0] == "I" && ((Same(p[1], who) && Same(p[2], me)) || (Same(p[1], me) && Same(p[2], who)))); l.Add(new string[] { "F", me, who }); changed = true; msg = "friends";
        } else if (!l.Exists(p => p[0] == "I" && Same(p[1], me) && Same(p[2], who))) { l.Add(new string[] { "I", me, who }); changed = true; msg = "sent"; Console.WriteLine("  * " + me + " sent a friend invite to " + who); }
        else msg = "sent";
      }
      if (q.TryGetValue("accept", out who) && (who = CleanName(who)) != "" && l.Exists(p => p[0] == "I" && Same(p[1], who) && Same(p[2], me))) {
        l.RemoveAll(p => p[0] == "I" && ((Same(p[1], who) && Same(p[2], me)) || (Same(p[1], me) && Same(p[2], who))));
        if (!areFriends(me, who)) l.Add(new string[] { "F", who, me });
        changed = true; msg = "friends"; Console.WriteLine("  * " + me + " and " + who + " are friends now");
      }
      if (q.TryGetValue("decline", out who) && (who = CleanName(who)) != "") { if (l.RemoveAll(p => p[0] == "I" && Same(p[1], who) && Same(p[2], me)) > 0) changed = true; }
      if (q.TryGetValue("remove", out who) && (who = CleanName(who)) != "") { if (l.RemoveAll(p => p[0] == "F" && ((Same(p[1], who) && Same(p[2], me)) || (Same(p[1], me) && Same(p[2], who)))) > 0) changed = true; }
      if (changed) SaveFriends(l);
      // my lists, and where my friends are right now
      List<string> friends = new List<string>(), incoming = new List<string>(), outgoing = new List<string>();
      foreach (string[] p in l) {
        if (p[0] == "F") { if (Same(p[1], me)) friends.Add(p[2]); else if (Same(p[2], me)) friends.Add(p[1]); }
        else if (p[0] == "I") { if (Same(p[2], me)) incoming.Add(p[1]); else if (Same(p[1], me)) outgoing.Add(p[2]); }
      }
      StringBuilder sb = new StringBuilder("{\"msg\":\"" + msg + "\",\"friends\":[");
      lock (L) {
        for (int i = 0; i < friends.Count; i++) {
          string f = friends[i], host = "", hostName = "", status = "offline";
          foreach (LanClient c in clients.Values) {
            if (c.Id == null || !Same(c.Name, f)) continue;
            if (status == "offline") status = "online";
            if (c.Id.StartsWith("keevys-")) { host = c.Id.Substring(7); hostName = c.Name; status = c.Status == "playing" ? "playing" : "hosting"; break; }
            foreach (string lk in c.Links) { LanClient h; if (lk.StartsWith("keevys-") && clients.TryGetValue(lk, out h)) { host = lk.Substring(7); hostName = h.Name; status = h.Status == "playing" ? "playing" : "in a lobby"; } }
          }
          if (i > 0) sb.Append(',');
          sb.Append("{\"name\":\"" + Esc(f) + "\",\"status\":\"" + status + "\",\"host\":\"" + Esc(host) + "\",\"hostName\":\"" + Esc(hostName) + "\"}");
        }
      }
      sb.Append("],\"incoming\":[");for (int i = 0; i < incoming.Count; i++) { if (i > 0) sb.Append(','); sb.Append("\"" + Esc(incoming[i]) + "\""); }
      sb.Append("],\"outgoing\":[");for (int i = 0; i < outgoing.Count; i++) { if (i > 0) sb.Append(','); sb.Append("\"" + Esc(outgoing[i]) + "\""); }
      return sb.Append("]}").ToString();
    }
  }

  static string HostsJson() {
    StringBuilder sb = new StringBuilder("[");
    lock (L) {
      bool first = true;
      foreach (LanClient c in clients.Values) {
        if (c.Id == null || !c.Id.StartsWith("keevys-")) continue;
        if (!first) sb.Append(',');
        first = false;
        sb.Append("{\"id\":\"" + Esc(c.Id) + "\",\"name\":\"" + Esc(c.Name) + "\",\"players\":" + (c.Links.Count + 1) + ",\"status\":\"" + c.Status + "\"}");
      }
    }
    return sb.Append("]").ToString();
  }

  static byte[] ReadN(Stream s, int n) {
    byte[] b = new byte[n];
    int got = 0;
    while (got < n) {
      int r = s.Read(b, got, n - got);
      if (r <= 0) throw new IOException("closed");
      got += r;
    }
    return b;
  }

  static void WsLoop(TcpClient tcp, Stream s, string key, string ip) {
    string accept = Convert.ToBase64String(SHA1.Create().ComputeHash(Encoding.ASCII.GetBytes(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
    byte[] h = Encoding.ASCII.GetBytes("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
    s.Write(h, 0, h.Length);
    LanClient me = new LanClient();
    me.Tcp = tcp;
    me.S = s;
    me.Ip = ip;
    try {
      MemoryStream msg = new MemoryStream();
      while (true) {
        byte[] h2 = ReadN(s, 2);
        Interlocked.Exchange(ref me.LastSeen, DateTime.UtcNow.Ticks);
        bool fin = (h2[0] & 0x80) != 0;
        int op = h2[0] & 0x0F;
        bool masked = (h2[1] & 0x80) != 0;
        long len = h2[1] & 0x7F;
        if (len == 126) { byte[] e = ReadN(s, 2); len = (e[0] << 8) | e[1]; }
        else if (len == 127) { byte[] e = ReadN(s, 8); len = 0; for (int i = 0; i < 8; i++) len = (len << 8) | e[i]; }
        if (len > (1 << 22)) break;
        byte[] mask = masked ? ReadN(s, 4) : null;
        byte[] data = ReadN(s, (int)len);
        if (masked) for (int i = 0; i < data.Length; i++) data[i] ^= mask[i % 4];
        if (op == 8) break;
        if (op == 9) { SendFrame(me, 10, data); continue; }
        if (op == 10) continue;
        msg.Write(data, 0, data.Length);
        if (fin) {
          string text = Encoding.UTF8.GetString(msg.ToArray());
          msg.SetLength(0);
          OnMessage(me, text);
        }
      }
    } catch { }
    Drop(me);
  }

  static void SendFrame(LanClient c, int op, byte[] payload) {
    MemoryStream f = new MemoryStream();
    f.WriteByte((byte)(0x80 | op));
    if (payload.Length < 126) f.WriteByte((byte)payload.Length);
    else if (payload.Length <= 65535) { f.WriteByte(126); f.WriteByte((byte)(payload.Length >> 8)); f.WriteByte((byte)payload.Length); }
    else { f.WriteByte(127); for (int i = 7; i >= 0; i--) f.WriteByte((byte)((long)payload.Length >> (8 * i))); }
    f.Write(payload, 0, payload.Length);
    byte[] all = f.ToArray();
    try { lock (c.WriteLock) { c.S.Write(all, 0, all.Length); } } catch { }
  }

  static void Send(LanClient c, string text) { if (c != null) SendFrame(c, 1, Encoding.UTF8.GetBytes(text)); }

  static string p0(string m) { int i = m.IndexOf('|'); return i < 0 ? m : m.Substring(0, i); }

  static void OnMessage(LanClient me, string m) {
    string[] p = m.Split(new char[] { '|' }, p0(m) == "hello" ? 4 : 3);
    LanClient t = null;
    switch (p[0]) {
      case "hello": {
        string want = p.Length > 1 ? p[1] : "";
        string token = p.Length > 2 ? p[2] : "";
        LanClient old = null;
        bool rejoin = false;
        lock (L) {
          if (me.Id != null) return;
          if (want != "" && clients.TryGetValue(want, out old)) {
            // Same player reconnecting (matching secret token) replaces their stale connection.
            if (token == "" || old.Token != token) { Send(me, "taken"); return; }
            clients.Remove(want);
            rejoin = true;
          } else old = null;
          me.Id = want != "" ? want : "p" + (nextId++);
          me.Token = token;
          me.Name = p.Length > 3 ? p[3] : "";
          if (me.Name.Length > 24) me.Name = me.Name.Substring(0, 24);
          if (old != null) { foreach (string l in old.Links) me.Links.Add(l); old.Links.Clear(); }
          clients[me.Id] = me;
        }
        if (old != null) { old.Id = null; try { old.Tcp.Close(); } catch { } }
        Send(me, "welcome|" + me.Id);
        Console.WriteLine("  + " + me.Id + " [" + me.Name + " @ " + me.Ip + "]" + (rejoin ? " reconnected" : me.Id.StartsWith("keevys-") ? " is HOSTING" : " connected"));
        break;
      }
      case "connect": {
        if (me.Id == null || p.Length < 2) return;
        lock (L) {
          clients.TryGetValue(p[1], out t);
          if (t != null && t != me) { me.Links.Add(t.Id); t.Links.Add(me.Id); } else t = null;
        }
        if (t == null) { Send(me, "nopeer|" + p[1]); return; }
        Send(t, "conn|" + me.Id);
        Send(me, "accepted|" + t.Id);
        Console.WriteLine("  " + me.Id + " joined " + t.Name + "'s game");
        break;
      }
      case "msg": {
        if (me.Id == null || p.Length < 3) return;
        lock (L) { if (me.Links.Contains(p[1])) clients.TryGetValue(p[1], out t); }
        if (t != null) Send(t, "msg|" + me.Id + "|" + p[2]);
        break;
      }
      case "room": {
        if (me.Id == null || p.Length < 3 || p[2].Length == 0 || p[2].Length > 16) return;
        string rn = p[2];
        List<LanClient> others = null;
        lock (L) {
          HashSet<LanClient> set;
          if (!RoomMembers.TryGetValue(rn, out set)) { set = new HashSet<LanClient>(); RoomMembers[rn] = set; }
          if (p[1] == "join") { if (set.Add(me)) { me.Rooms.Add(rn); Console.WriteLine("  " + me.Id + " [" + me.Name + "] entered the " + rn); } }
          else if (p[1] == "leave" && set.Remove(me)) { me.Rooms.Remove(rn); others = new List<LanClient>(set); }
        }
        if (others != null) foreach (LanClient o in others) Send(o, "rleave|" + rn + "|" + me.Id);
        break;
      }
      case "rmsg": {
        if (me.Id == null || p.Length < 3) return;
        List<LanClient> targets;
        lock (L) {
          HashSet<LanClient> set;
          if (!RoomMembers.TryGetValue(p[1], out set) || !set.Contains(me)) return;
          targets = new List<LanClient>(set);
        }
        string fwd = "rmsg|" + p[1] + "|" + me.Id + "|" + p[2];
        foreach (LanClient o in targets) if (o != me) Send(o, fwd);
        break;
      }
      case "meta": {
        if (p.Length > 1 && (p[1] == "lobby" || p[1] == "playing")) me.Status = p[1];
        break;
      }
      case "leave": {
        if (me.Id == null || p.Length < 2) return;
        lock (L) {
          if (me.Links.Remove(p[1]) && clients.TryGetValue(p[1], out t)) t.Links.Remove(me.Id); else t = null;
        }
        if (t != null) Send(t, "leave|" + me.Id);
        break;
      }
    }
  }

  static void Drop(LanClient me) {
    List<LanClient> notify = new List<LanClient>();
    List<KeyValuePair<string, LanClient>> roomNotify = new List<KeyValuePair<string, LanClient>>();
    lock (L) {
      foreach (string rn in me.Rooms) {
        HashSet<LanClient> set;
        if (RoomMembers.TryGetValue(rn, out set) && set.Remove(me) && me.Id != null)
          foreach (LanClient o in set) roomNotify.Add(new KeyValuePair<string, LanClient>(rn, o));
      }
      me.Rooms.Clear();
      if (me.Id != null) {
        LanClient cur;
        if (clients.TryGetValue(me.Id, out cur) && cur == me) clients.Remove(me.Id);
        foreach (string id in me.Links) {
          LanClient o;
          if (clients.TryGetValue(id, out o)) { o.Links.Remove(me.Id); notify.Add(o); }
        }
        me.Links.Clear();
      }
    }
    foreach (LanClient o in notify) Send(o, "leave|" + me.Id);
    foreach (KeyValuePair<string, LanClient> kv in roomNotify) Send(kv.Value, "rleave|" + kv.Key + "|" + me.Id);
    if (me.Id != null) Console.WriteLine("  - " + me.Id + " left");
    try { me.Tcp.Close(); } catch { }
  }
}
'@

# After an automatic restart the old server may still be letting go of the port, so try for a few seconds
$started = $false
for ($try = 0; $try -lt 10 -and -not $started; $try++) {
  try { [LanServer]::Start($root, $port); $started = $true } catch { $startError = $_; Start-Sleep -Seconds 1 }
}
if (-not $started) {
  Write-Host ""
  Write-Host "  Could not start on port $port. Is the server already running in another window?" -ForegroundColor Red
  Write-Host "  $startError"
  exit 1
}

# Secure (https) address for voice chat: browsers only let a page use the microphone over https (or on localhost).
# Makes a self-signed certificate for this PC once and reuses it.
$securePort = 8443
$secureOn = $false
try {
  $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.FriendlyName -eq 'Keevys LAN Server' -and $_.NotAfter -gt (Get-Date).AddDays(7) -and $_.HasPrivateKey } | Select-Object -First 1
  if (-not $cert) {
    $names = @('localhost', $env:COMPUTERNAME) + @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.*' } | ForEach-Object { $_.IPAddress })
    $san = ($names | ForEach-Object { if ($_ -match '^\d+\.\d+\.\d+\.\d+$') { "IPAddress=$_" } else { "DNS=$_" } }) -join '&'
    $cert = New-SelfSignedCertificate -Subject "CN=Keevys LAN Server" -FriendlyName 'Keevys LAN Server' -CertStoreLocation Cert:\CurrentUser\My `
      -KeyAlgorithm RSA -KeyLength 2048 -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(5) `
      -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.1", "2.5.29.17={text}$san")
  }
  [LanServer]::StartSecure($securePort, $cert)
  $secureOn = $true
} catch { Write-Host "  (Voice chat over https is off: $_)" -ForegroundColor DarkGray }

$ips = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.*' } | ForEach-Object { $_.IPAddress }
Write-Host ""
Write-Host "  FIVE NIGHTS AT KEEVY'S - LAN SERVER" -ForegroundColor Red
Write-Host "  This computer:   http://localhost:$port" -ForegroundColor Green
foreach ($ip in $ips) { Write-Host "  Other devices:   http://${ip}:$port" -ForegroundColor Yellow }
if ($secureOn) {
  foreach ($ip in $ips) { Write-Host "  With voice chat: https://${ip}:$securePort  (click Advanced > Continue on the warning)" -ForegroundColor Magenta }
}
Write-Host "  LAN multiplayer is ON - no codes needed. Close this window to stop the server."
$autoUpdate = (Test-Path (Join-Path $root '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)
if ($autoUpdate) { Write-Host "  Auto-update is ON: new versions pushed to GitHub are pulled in every 30 seconds." -ForegroundColor Cyan }
Write-Host ""

# Never let git stop and wait for a password while running in the background
$env:GIT_TERMINAL_PROMPT = '0'
$env:GCM_INTERACTIVE = 'never'
# A stray Ctrl+C signal must not stop the server (closing the window still does)
try { [Console]::TreatControlCAsInput = $true } catch { }
# Run git in its own hidden window. Checking GitHub for updates used to send a Ctrl+C to this window
# (from the sign-in helper), which silently closed the whole server a few seconds after it started.
$script:gitCode = 0
function Git-Run([string]$gitArgs) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'git'; $psi.Arguments = "-C `"$root`" $gitArgs"
  $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $out = $p.StandardOutput.ReadToEnd(); $null = $p.StandardError.ReadToEnd()
  $p.WaitForExit(); $script:gitCode = $p.ExitCode
  return $out.Trim()
}
$lastCheck = [DateTime]::MinValue
$warnedDirty = $false
while ($true) {
  Start-Sleep -Seconds 1
  if (-not $autoUpdate -or ((Get-Date) - $lastCheck).TotalSeconds -lt 30) { continue }
  $lastCheck = Get-Date
  try {
    $null = Git-Run 'fetch -q origin'
    if ($script:gitCode -ne 0) { continue }
    $local = Git-Run 'rev-parse HEAD'
    $remote = Git-Run 'rev-parse "@{u}"'
    if (-not $remote -or $script:gitCode -ne 0 -or $local -eq $remote) { continue }
    # Only update when this PC has no unsaved edits, so nothing here ever gets overwritten
    if (Git-Run 'status --porcelain --untracked-files=no') {
      if (-not $warnedDirty) { Write-Host "  ! A new version is on GitHub, but this PC has unsaved edits. Commit or undo them to get the update." -ForegroundColor Yellow; $warnedDirty = $true }
      continue
    }
    $warnedDirty = $false
    $changed = (Git-Run "diff --name-only $local $remote") -split "`n"
    $null = Git-Run 'merge --ff-only -q "@{u}"'
    if ($script:gitCode -ne 0) { Write-Host "  ! Couldn't update automatically: this PC has its own commits. Run 'git pull' to combine them." -ForegroundColor Yellow; continue }
    Write-Host ("  OK Updated to the latest version: " + (Git-Run "log -1 --format=%h_%s")) -ForegroundColor Green
    if ($changed -match '^serve\.ps1$') {
      Write-Host "  The server itself changed, restarting it..." -ForegroundColor Green
      exit 3
    }
  } catch { }
}
