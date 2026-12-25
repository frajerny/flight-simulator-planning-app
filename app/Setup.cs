// Installer and uninstaller in one small program. With the app's files appended to it, it
// installs; without them (Uninstall.exe, beside the installed app) it uninstalls.
// Everything is for the current user only, so Windows never asks for administrator rights.
// Switches: /silent, /dir "folder", /removedata (uninstall: also delete settings and sign-ins)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Preflight Setup")]
[assembly: AssemblyProduct("Preflight")]
[assembly: AssemblyVersion("2.0.0.0")]

static class Setup {
  public const string App = "Preflight", Version = "2.0.0", Exe = "Preflight.exe", Uninst = "Uninstall.exe", List = "installed-files.txt";
  const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Preflight2";
  static readonly byte[] Mark = Encoding.ASCII.GetBytes("PFSETUP1"); // file end: length (8), SHA-256 (32), mark (8)
  public static string Default = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", App);
  static string Data = Environment.GetEnvironmentVariable("PREFLIGHT_DATA") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Preflight");
  static string Link = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), App + ".lnk");
  static string Me = Application.ExecutablePath;

  [STAThread]
  static int Main(string[] args) {
    Application.EnableVisualStyles();
    Application.SetCompatibleTextRenderingDefault(false);
    var silent = args.Contains("/silent"); var dir = After(args, "/dir"); var from = After(args, "/from");
    try {
      if (from != null) return Remove(from, silent, args.Contains("/removedata"));
      if (HasFiles()) {
        if (!silent) { var w = new Window(Clean(dir ?? Existing() ?? Default)); Application.Run(w); return w.Done ? 0 : 1; }
        dir = Clean(dir ?? Existing() ?? Default);
        Install(dir, null); Register(dir); return 0;
      }
      if (!File.Exists(Path.Combine(Path.GetDirectoryName(Me), List))) throw new Exception("This setup file is incomplete. Copy or download it again.");
      // Uninstall.exe can't delete itself, so a temporary copy does the work
      var temp = Path.Combine(Path.GetTempPath(), "PreflightAI-uninstall-" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".exe");
      File.Copy(Me, temp);
      Process.Start(new ProcessStartInfo(temp, "/from \"" + Path.GetDirectoryName(Me) + "\"" + (silent ? " /silent" : "") + (args.Contains("/removedata") ? " /removedata" : "")) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
      return 0;
    } catch (Exception x) {
      if (silent) Console.Error.WriteLine(x.Message); else MessageBox.Show(x.Message, App, MessageBoxButtons.OK, MessageBoxIcon.Error);
      return 2;
    }
  }

  static string After(string[] a, string k) { var i = Array.IndexOf(a, k); return i >= 0 && i + 1 < a.Length ? a[i + 1] : null; }
  static string Clean(string d) { d = Path.GetFullPath(d); return (d == Path.GetPathRoot(d) ? Path.Combine(d, App) : d).TrimEnd('\\'); }
  static string Existing() { using (var k = Registry.CurrentUser.OpenSubKey(Key)) { var d = k == null ? null : k.GetValue("InstallLocation") as string; return d != null && Directory.Exists(d) ? d : null; } }

  static Stream Open(out long len, out byte[] hash) {
    var f = new FileStream(Me, FileMode.Open, FileAccess.Read, FileShare.Read, 1 << 20); var end = new byte[48]; len = 0; hash = null;
    if (f.Length > 48) {
      f.Seek(-48, SeekOrigin.End); var got = 0; while (got < 48) got += f.Read(end, got, 48 - got);
      if (end.Skip(40).SequenceEqual(Mark)) { len = BitConverter.ToInt64(end, 0); hash = end.Skip(8).Take(32).ToArray(); if (len > 0 && len <= f.Length - 48) return new Part(f, f.Length - 48 - len, len); }
    }
    f.Dispose(); return null;
  }
  static bool HasFiles() { long n; byte[] h; using (var s = Open(out n, out h)) return s != null; }

  // Is our app, in this folder, running? Another program called Preflight doesn't count.
  public static bool Running(string dir) {
    foreach (var p in Process.GetProcessesByName("Preflight")) try { if (string.Equals(p.MainModule.FileName, Path.Combine(dir, Exe), StringComparison.OrdinalIgnoreCase)) return true; } catch (Exception) { }
    return false;
  }

  public static void Install(string dir, Action<double, string> tell) {
    tell = tell ?? ((a, b) => { });
    if (Running(dir)) throw new Exception(App + " is open. Close it, then try again.");
    var update = File.Exists(Path.Combine(dir, List));
    if (!update && Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any()) throw new Exception("That folder already has other files in it. Choose an empty or new folder.");
    long len; byte[] want; var made = new List<string>();
    using (var s = Open(out len, out want)) {
      var free = new DriveInfo(Path.GetPathRoot(dir)).AvailableFreeSpace;
      if (free < len + (200L << 20)) throw new Exception("There isn't enough space on this drive. " + App + " needs about 1.5 GB.");
      // A damaged or half-downloaded setup file is refused before anything is written
      using (var sha = SHA256.Create()) {
        var b = new byte[1 << 20]; long at = 0; int n;
        while ((n = s.Read(b, 0, b.Length)) > 0) { sha.TransformBlock(b, 0, n, null, 0); at += n; tell(.3 * at / len, "Checking the setup file"); }
        sha.TransformFinalBlock(b, 0, 0);
        if (at != len || !sha.Hash.SequenceEqual(want)) throw new Exception("This setup file is damaged. Copy or download it again.");
      }
      s.Position = 0;
      try {
        using (var z = new ZipArchive(s, ZipArchiveMode.Read, true)) {
          long total = z.Entries.Sum(e => e.Length), done = 0; var b = new byte[1 << 20];
          foreach (var e in z.Entries) {
            var to = Path.GetFullPath(Path.Combine(dir, e.FullName));
            if (!to.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase)) throw new Exception("This setup file is damaged. Copy or download it again.");
            Directory.CreateDirectory(Path.GetDirectoryName(to)); made.Add(e.FullName);
            using (var i = e.Open()) using (var o = new FileStream(to, FileMode.Create)) { int n; while ((n = i.Read(b, 0, b.Length)) > 0) { o.Write(b, 0, n); done += n; tell(.3 + .7 * done / total, "Copying files"); } }
          }
        }
        if (update) foreach (var old in File.ReadAllLines(Path.Combine(dir, List)).Except(made.Concat(new[] { List }), StringComparer.OrdinalIgnoreCase)) Drop(dir, old);
        File.WriteAllLines(Path.Combine(dir, List), made.Concat(new[] { List }));
      } catch { if (!update) { foreach (var f in made) try { Drop(dir, f); } catch (IOException) { } Tidy(dir, made); } throw; }
    }
  }

  public static void Register(string dir) {
    var exe = Path.Combine(dir, Exe);
    // The shell's Unicode interface: the simpler script one breaks on folder names like "Paweł"
    var l = (IShellLinkW)new ShellLink();
    l.SetPath(exe); l.SetWorkingDirectory(dir); l.SetDescription("Plan flights with SimBrief, ChartFox and the MSFS planner");
    ((IPersistFile)l).Save(Link, true);
    using (var k = Registry.CurrentUser.CreateSubKey(Key)) {
      k.SetValue("DisplayName", App); k.SetValue("DisplayVersion", Version); k.SetValue("Publisher", App); k.SetValue("DisplayIcon", exe); k.SetValue("InstallLocation", dir);
      k.SetValue("UninstallString", "\"" + Path.Combine(dir, Uninst) + "\""); k.SetValue("QuietUninstallString", "\"" + Path.Combine(dir, Uninst) + "\" /silent");
      k.SetValue("EstimatedSize", (int)(File.ReadAllLines(Path.Combine(dir, List)).Sum(f => new FileInfo(Path.Combine(dir, f)).Length) / 1024), RegistryValueKind.DWord);
      k.SetValue("NoModify", 1, RegistryValueKind.DWord); k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
    }
  }

  static void Drop(string dir, string f) {
    var p = Path.GetFullPath(Path.Combine(dir, f));
    if (p.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase) && File.Exists(p)) File.Delete(p);
  }
  // Remove folders we made, but only once they are empty
  static void Tidy(string dir, IEnumerable<string> files) {
    foreach (var d in files.Select(f => Path.GetDirectoryName(Path.Combine(dir, f))).Concat(new[] { dir }).Distinct().OrderByDescending(d => d.Length))
      if (Directory.Exists(d) && !Directory.EnumerateFileSystemEntries(d).Any()) Directory.Delete(d);
  }

  static int Remove(string dir, bool silent, bool data) {
    try {
      dir = Clean(dir); var list = Path.Combine(dir, List);
      if (!File.Exists(list)) throw new Exception(App + " isn't installed in " + dir + ".");
      if (!silent) using (var q = new Ask()) { if (q.ShowDialog() != DialogResult.OK) return 1; data = q.Data.Checked; }
      while (Running(dir)) {
        if (silent) throw new Exception(App + " is open. Close it, then try again.");
        if (MessageBox.Show(App + " is open. Close it, then press Retry.", App, MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning) != DialogResult.Retry) return 1;
      }
      var files = File.ReadAllLines(list); // only files we installed are ever deleted
      foreach (var f in files.Where(f => f != List && f != Uninst)) Drop(dir, f);
      for (var i = 0; ; i++) try { Drop(dir, Uninst); break; } catch (UnauthorizedAccessException) { if (i == 20) throw; System.Threading.Thread.Sleep(250); }
      Drop(dir, List); Tidy(dir, files);
      using (var k = Registry.CurrentUser.OpenSubKey(Key)) if (k == null || !string.Equals(k.GetValue("InstallLocation") as string, dir, StringComparison.OrdinalIgnoreCase)) data = data && k == null; else {
        if (File.Exists(Link)) File.Delete(Link);
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
      }
      if (data) try { var p = Path.Combine(Data, "Browser"); if (Directory.Exists(p)) Directory.Delete(p, true); Drop(Data, "model.log"); Tidy(Data, new string[0]); }
        catch (Exception x) { if (!(x is IOException || x is UnauthorizedAccessException)) throw; if (!silent) MessageBox.Show("The app is gone, but some settings are still in use. You can delete this folder yourself:\n" + Data, App); }
      if (!silent) MessageBox.Show(App + " has been removed.", App, MessageBoxButtons.OK, MessageBoxIcon.Information);
      return 0;
    } finally { // delete this temporary copy a moment after it exits
      if (Path.GetFileName(Me).StartsWith("PreflightAI-uninstall-")) Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & del \"" + Me + "\"") { CreateNoWindow = true, UseShellExecute = false });
    }
  }

  public static Font Text = new Font("Segoe UI", 10f), Head = new Font("Segoe UI Semibold", 16f);

  class Ask : Form {
    public CheckBox Data = new CheckBox { Text = "Also delete my settings and website sign-ins", AutoSize = true, Location = new Point(24, 92) };
    public Ask() {
      Text = App; Font = Setup.Text; ClientSize = new Size(440, 190); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen; Icon = Icon.ExtractAssociatedIcon(Me);
      var yes = new Button { Text = "Uninstall", DialogResult = DialogResult.OK, Size = new Size(110, 34), Location = new Point(188, 138) };
      var no = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Size = new Size(110, 34), Location = new Point(306, 138) };
      Controls.AddRange(new Control[] { new Label { Text = "Uninstall " + App + "?", Font = Head, AutoSize = true, Location = new Point(20, 18) }, new Label { Text = "This removes the app and its offline AI model.", AutoSize = true, Location = new Point(21, 58) }, Data, yes, no });
      AcceptButton = yes; CancelButton = no;
    }
  }

  class Window : Form {
    public bool Done; bool busy;
    readonly TextBox where = new TextBox { Location = new Point(24, 124), Width = 352 };
    readonly Button change = new Button { Text = "Change…", Location = new Point(384, 122), Size = new Size(92, 30) }, go = new Button { Text = "Install", Location = new Point(366, 214), Size = new Size(110, 36) };
    readonly ProgressBar bar = new ProgressBar { Location = new Point(24, 176), Size = new Size(452, 14), Maximum = 1000, Visible = false };
    readonly Label head = new Label { Text = "Install " + App, Font = Head, AutoSize = true, Location = new Point(20, 18) }, note = new Label { Text = "Plans flights with an offline AI, SimBrief, ChartFox and the MSFS planner. Needs about 1.3 GB and adds a Start menu shortcut.", Location = new Point(21, 56), Size = new Size(455, 44) }, say = new Label { Location = new Point(21, 196), Size = new Size(335, 58) };
    public Window(string dir) {
      Text = App + " Setup"; Font = Setup.Text; ClientSize = new Size(500, 268); FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; StartPosition = FormStartPosition.CenterScreen; Icon = Icon.ExtractAssociatedIcon(Me);
      where.Text = dir; AcceptButton = go;
      Controls.AddRange(new Control[] { head, note, new Label { Text = "Install in", AutoSize = true, Location = new Point(21, 102) }, where, change, bar, say, go });
      change.Click += (s, e) => { using (var f = new FolderBrowserDialog { Description = "Choose where to put the " + App + " folder" }) if (f.ShowDialog(this) == DialogResult.OK) where.Text = Path.Combine(f.SelectedPath, App); };
      go.Click += async (s, e) => { if (Done) { Process.Start(new ProcessStartInfo(Path.Combine(where.Text, Exe)) { WorkingDirectory = where.Text }); Close(); } else await Run(); };
      FormClosing += (s, e) => { if (busy) { e.Cancel = true; say.Text = "Please wait, this takes a few seconds."; } };
    }
    async Task Run() {
      busy = true; go.Enabled = change.Enabled = where.Enabled = false; bar.Visible = true;
      try {
        var dir = where.Text = Clean(where.Text.Trim()); var last = -1; var ui = new Progress<Tuple<int, string>>(t => { if (!busy) return; bar.Value = t.Item1; say.Text = t.Item2; });
        await Task.Run(() => Install(dir, (p, t) => { var v = (int)(p * 1000); if (v != last) { last = v; ((IProgress<Tuple<int, string>>)ui).Report(Tuple.Create(Math.Min(1000, v), t)); } }));
        Register(dir); Done = true; bar.Value = 1000; head.Text = App + " is installed"; say.Text = "You'll find it in the Start menu."; go.Text = "Open";
      } catch (Exception x) { bar.Visible = false; say.Text = x.Message; change.Enabled = where.Enabled = true; }
      busy = false; go.Enabled = true; go.Focus();
    }
  }
}

[ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }
[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
interface IShellLinkW {
  void GetPath(IntPtr a, int b, IntPtr c, uint d); void GetIDList(out IntPtr a); void SetIDList(IntPtr a); void GetDescription(IntPtr a, int b);
  void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetWorkingDirectory(IntPtr a, int b);
  void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
  void GetArguments(IntPtr a, int b); void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s); void GetHotkey(out short a); void SetHotkey(short a); void GetShowCmd(out int a); void SetShowCmd(int a);
  void GetIconLocation(IntPtr a, int b, out int c); void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i); void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r); void Resolve(IntPtr h, uint f);
  void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
}

// The appended files, read as if they were a file of their own
class Part : Stream {
  readonly Stream s; readonly long from, len; long at;
  public Part(Stream s, long from, long len) { this.s = s; this.from = from; this.len = len; }
  public override int Read(byte[] b, int o, int n) { n = (int)Math.Min(n, len - at); if (n <= 0) return 0; s.Position = from + at; n = s.Read(b, o, n); at += n; return n; }
  public override long Seek(long o, SeekOrigin w) { return at = w == SeekOrigin.Begin ? o : w == SeekOrigin.Current ? at + o : len + o; }
  public override long Position { get { return at; } set { at = value; } }
  public override long Length { get { return len; } }
  public override bool CanRead { get { return true; } } public override bool CanSeek { get { return true; } } public override bool CanWrite { get { return false; } }
  public override void Flush() { } public override void SetLength(long v) { throw new NotSupportedException(); } public override void Write(byte[] b, int o, int n) { throw new NotSupportedException(); }
  protected override void Dispose(bool d) { if (d) s.Dispose(); base.Dispose(d); }
}
