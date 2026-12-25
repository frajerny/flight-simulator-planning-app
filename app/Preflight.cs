// The Windows shell around the page. It shows index.html in one browser, puts ChartFox,
// the planner and SimBrief in their own browsers on top, and runs the offline model.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Preflight")]
[assembly: AssemblyProduct("Preflight")]
[assembly: AssemblyVersion("2.0.0.0")]

static class Program {
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);

  [STAThread]
  static void Main() {
    bool first;
    using (var one = new Mutex(true, "Preflight-one-window", out first)) {
      if (!first) {
        foreach (var p in Process.GetProcessesByName("Preflight"))
          if (p.MainWindowHandle != IntPtr.Zero) { if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
        return;
      }
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      Application.Run(new Shell());
    }
  }
}

class Shell : Form {
  const string Home = "https://preflight.example/";
  static readonly Dictionary<string, string> Sites = new Dictionary<string, string> { { "charts", "chartfox.org" }, { "planner", "planner.flightsimulator.com" }, { "simbrief", "dispatch.simbrief.com" } };
  static readonly Dictionary<string, string> Files = new Dictionary<string, string> { { "/", "index.html" }, { "/index.html", "index.html" }, { "/data.js", "data.js" }, { "/routes.js", "routes.js" }, { "/brain.js", "brain.js" }, { "/llm.js", "llm.js" } };

  readonly string data = Environment.GetEnvironmentVariable("PREFLIGHT_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Preflight");
  readonly WebView2 page = new WebView2();
  readonly Dictionary<string, WebView2> webs = new Dictionary<string, WebView2>();
  readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(60) };
  readonly JavaScriptSerializer json = new JavaScriptSerializer();
  CoreWebView2Environment env;
  Model model;

  public Shell() {
    Text = "Preflight";
    Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    BackColor = Color.FromArgb(27, 28, 30);
    AutoScaleMode = AutoScaleMode.None;
    double k; using (var g = CreateGraphics()) k = g.DpiX / 96.0;
    var area = Screen.PrimaryScreen.WorkingArea;
    MinimumSize = new Size((int)(420 * k), (int)(560 * k));
    Size = new Size(Math.Min(area.Width, (int)(1380 * k)), Math.Min(area.Height, (int)(880 * k)));
    StartPosition = FormStartPosition.CenterScreen;
    page.Dock = DockStyle.Fill;
    page.DefaultBackgroundColor = BackColor;
    Controls.Add(page);
    Load += async (s, e) => { try { await Start(); } catch (Exception x) { Fail(x); } };
    FormClosed += (s, e) => { if (model != null) model.Dispose(); };
  }

  void Fail(Exception x) {
    var missing = x is WebView2RuntimeNotFoundException;
    MessageBox.Show(this, missing ? "Preflight needs the Microsoft Edge WebView2 Runtime. Install it from Microsoft's website, then open Preflight again." : "Preflight could not start.\n\n" + x.Message, "Preflight", MessageBoxButtons.OK, MessageBoxIcon.Error);
    Close();
  }

  async Task Start() {
    Directory.CreateDirectory(data);
    model = Model.Run(AppDomain.CurrentDomain.BaseDirectory, data);
    env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(data, "Browser"));
    await page.EnsureCoreWebView2Async(env);
    var c = page.CoreWebView2;
    c.Settings.AreDevToolsEnabled = false;
    c.Settings.IsStatusBarEnabled = false;
    c.Settings.IsZoomControlEnabled = false;
    c.Settings.AreBrowserAcceleratorKeysEnabled = false;
    c.AddWebResourceRequestedFilter(Home + "*", CoreWebView2WebResourceContext.All);
    c.WebResourceRequested += Serve;
    c.WebMessageReceived += Hear;
    c.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(Home, StringComparison.Ordinal)) e.Cancel = true; };
    c.NewWindowRequested += (s, e) => e.Handled = true;
    page.Source = new Uri(Home);
  }

  // The page and the model are only reachable from our own page, never from the websites
  async void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs e) {
    var wait = e.GetDeferral();
    try {
      var path = new Uri(e.Request.Uri).AbsolutePath;
      if (path == "/llm/health" || path == "/llm/chat") {
        byte[] body = null;
        if (e.Request.Content != null) using (var m = new MemoryStream()) { e.Request.Content.CopyTo(m); body = m.ToArray(); }
        var code = 503; var answer = Encoding.UTF8.GetBytes("{}");
        if (model != null) try {
          var q = new HttpRequestMessage(body == null ? HttpMethod.Get : HttpMethod.Post, model.Url + (path == "/llm/health" ? "/health" : "/v1/chat/completions"));
          q.Headers.Add("Authorization", "Bearer " + model.Key);
          if (body != null) { q.Content = new ByteArrayContent(body); q.Content.Headers.TryAddWithoutValidation("Content-Type", "application/json"); }
          using (var r = await http.SendAsync(q)) { code = (int)r.StatusCode; answer = await r.Content.ReadAsByteArrayAsync(); }
        } catch (HttpRequestException) { } catch (TaskCanceledException) { }
        e.Response = Reply(answer, code, "application/json");
      } else if (Files.ContainsKey(path)) {
        var name = Files[path];
        e.Response = Reply(Resource(name), 200, name.EndsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8");
      } else e.Response = Reply(new byte[0], 404, "text/plain");
    } catch (Exception x) { Trace.WriteLine(x); }
    finally { wait.Complete(); }
  }

  CoreWebView2WebResourceResponse Reply(byte[] b, int code, string mime) {
    return env.CreateWebResourceResponse(new MemoryStream(b), code, code == 200 ? "OK" : "Error", "Content-Type: " + mime + "\r\nCache-Control: no-store");
  }

  static byte[] Resource(string n) {
    using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream(n)) using (var m = new MemoryStream()) { s.CopyTo(m); return m.ToArray(); }
  }

  async void Hear(object sender, CoreWebView2WebMessageReceivedEventArgs e) {
    try {
      if (!e.Source.StartsWith(Home, StringComparison.Ordinal)) return;
      var m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
      var what = Str(m, "do"); var site = Str(m, "site");
      if (what == "theme") { Dark(m.ContainsKey("dark") && true.Equals(m["dark"])); return; }
      if (what == "hide") { foreach (var w in webs.Values) w.Visible = false; page.Focus(); return; }
      if (!Sites.ContainsKey(site)) return;
      var v = await Web(site);
      if (what == "show") {
        v.Bounds = new Rectangle(Int(m, "x"), Int(m, "y"), Math.Max(1, Int(m, "w")), Math.Max(1, Int(m, "h")));
        foreach (var w in webs) if (w.Key != site) w.Value.Visible = false;
        if (!v.Visible) { v.Visible = true; v.BringToFront(); v.Focus(); }
      }
      if (what == "show" || what == "go") Go(v, site, Str(m, "url"));
      if (what == "back" && v.CoreWebView2.CanGoBack) v.CoreWebView2.GoBack();
      if (what == "reload") v.CoreWebView2.Reload();
    } catch (ObjectDisposedException) { } catch (InvalidOperationException) { }
  }

  static string Str(Dictionary<string, object> m, string k) { return m.ContainsKey(k) ? m[k] as string ?? "" : ""; }
  static int Int(Dictionary<string, object> m, string k) { return m.ContainsKey(k) ? (int)Math.Round(Convert.ToDouble(m[k])) : 0; }

  static void Go(WebView2 v, string site, string url) {
    Uri u;
    if (Uri.TryCreate(url, UriKind.Absolute, out u) && u.Scheme == "https" && u.Host == Sites[site]) v.CoreWebView2.Navigate(u.AbsoluteUri);
  }

  readonly Dictionary<string, Task<WebView2>> making = new Dictionary<string, Task<WebView2>>();
  Task<WebView2> Web(string site) {
    if (!making.ContainsKey(site)) making[site] = Make(site);
    return making[site];
  }

  async Task<WebView2> Make(string site) {
    var v = new WebView2 { Visible = false, DefaultBackgroundColor = BackColor, Bounds = new Rectangle(0, 0, 800, 600) };
    webs[site] = v;
    Controls.Add(v);
    var h = v.Handle;
    await v.EnsureCoreWebView2Async(env);
    var c = v.CoreWebView2;
    // Websites get no way to talk to the app. Sign-in popups open as normal small windows.
    c.Settings.IsWebMessageEnabled = false;
    c.Settings.AreHostObjectsAllowed = false;
    c.SourceChanged += (s, e) => page.CoreWebView2.PostWebMessageAsJson(json.Serialize(new Dictionary<string, object> { { "site", site }, { "url", c.Source } }));
    return v;
  }

  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int size);
  void Dark(bool on) { var v = on ? 1 : 0; DwmSetWindowAttribute(Handle, 20, ref v, 4); }
}

// The offline model: llama-server on a private port with a one-time key.
// A Windows job object ends it with the app, even if the app crashes.
class Model : IDisposable {
  public string Url, Key;
  Process proc; IntPtr job; StreamWriter log;

  [StructLayout(LayoutKind.Sequential)] struct Basic { public long a, b; public uint Flags; public UIntPtr c, d; public uint e; public UIntPtr f; public uint g, h; }
  [StructLayout(LayoutKind.Sequential)] struct Ext { public Basic B; public ulong i1, i2, i3, i4, i5, i6; public UIntPtr m1, m2, m3, m4; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr j, int c, ref Ext i, int n);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  public static Model Run(string dir, string data) {
    var exe = Path.Combine(dir, "engine", "llama-server.exe"); var gguf = Path.Combine(dir, "models", "Qwen3.5-2B-Q4_K_M.gguf");
    if (!File.Exists(exe) || !File.Exists(gguf)) return null; // the chat then uses its built-in rules
    var m = new Model();
    try {
      var free = new TcpListener(IPAddress.Loopback, 0); free.Start(); var port = ((IPEndPoint)free.LocalEndpoint).Port; free.Stop();
      var b = new byte[24]; using (var r = System.Security.Cryptography.RandomNumberGenerator.Create()) r.GetBytes(b);
      m.Key = BitConverter.ToString(b).Replace("-", ""); m.Url = "http://127.0.0.1:" + port;
      var threads = Math.Max(2, Math.Min(8, Environment.ProcessorCount / 2));
      var i = new ProcessStartInfo(exe, "-m \"" + gguf + "\" --host 127.0.0.1 --port " + port + " -c 4096 -np 1 -t " + threads + " --offline --no-webui --reasoning-budget 0 --cors-origins localhost") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true, RedirectStandardOutput = true };
      i.EnvironmentVariables["LLAMA_API_KEY"] = m.Key;
      m.log = new StreamWriter(Path.Combine(data, "model.log"), false) { AutoFlush = true };
      DataReceivedEventHandler w = (s, e) => { if (e.Data != null) lock (m) if (m.log != null) m.log.WriteLine(e.Data); };
      m.proc = new Process { StartInfo = i }; m.proc.OutputDataReceived += w; m.proc.ErrorDataReceived += w;
      m.proc.Start();
      m.job = CreateJobObject(IntPtr.Zero, null);
      var x = new Ext(); x.B.Flags = 0x2000; // end the model when the app ends
      SetInformationJobObject(m.job, 9, ref x, Marshal.SizeOf(typeof(Ext)));
      AssignProcessToJobObject(m.job, m.proc.Handle);
      m.proc.BeginOutputReadLine(); m.proc.BeginErrorReadLine();
      return m;
    } catch (Exception e) { Trace.WriteLine(e); m.Dispose(); return null; }
  }

  public void Dispose() {
    if (job != IntPtr.Zero) { CloseHandle(job); job = IntPtr.Zero; }
    lock (this) if (log != null) { log.Dispose(); log = null; }
  }
}
