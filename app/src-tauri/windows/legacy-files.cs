using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;

public static class LegacyFiles
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(string path, uint access, uint share,
        IntPtr security, uint creation, uint flags, IntPtr template);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder path,
        uint length, uint flags);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle file, int infoClass,
        ref byte data, uint size);

    [StructLayout(LayoutKind.Sequential)]
    private struct StandardInfo
    {
        public long Allocation, End;
        public uint LinkCount;
        public byte DeletePending, Directory;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle file, int infoClass,
        out StandardInfo data, uint size);

    public static bool HasOneLink(string path)
    {
        using (var file = File.Open(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        {
            StandardInfo info;
            if (!GetFileInformationByHandleEx(file.SafeFileHandle, 1, out info, (uint)Marshal.SizeOf(typeof(StandardInfo))))
                throw new Win32Exception(Marshal.GetLastWin32Error(), path);
            return info.LinkCount == 1;
        }
    }

    // Deny new writers and renames while checking the bytes and marking that same file for removal.
    public static bool Matches(string path, long size, string[] expected, bool remove)
    {
        const uint read = 0x80000000, delete = 0x10000, openExisting = 3, openReparsePoint = 0x200000;
        using (var handle = CreateFile(path, read | delete, 1, IntPtr.Zero, openExisting,
                                       openReparsePoint, IntPtr.Zero))
        {
            if (handle.IsInvalid)
            {
                int error = Marshal.GetLastWin32Error();
                if (error == 2 || error == 3) return false;
                throw new Win32Exception(error, path);
            }
            var resolved = new StringBuilder(32768);
            uint count = GetFinalPathNameByHandle(handle, resolved, (uint)resolved.Capacity, 0);
            if (count == 0 || count >= resolved.Capacity) throw new IOException(path);
            string actual = resolved.ToString();
            string prefix = path.StartsWith(@"\\") ? @"\\?\UNC\" + path.Substring(2) : @"\\?\" + path;
            if (!String.Equals(actual, prefix, StringComparison.OrdinalIgnoreCase)) return false;
            using (var stream = new FileStream(handle, FileAccess.Read))
            using (var sha = SHA256.Create())
            {
                if (stream.Length != size) return false;
                string checksum = BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
                if (!Array.Exists(expected, hash => String.Equals(hash, checksum, StringComparison.OrdinalIgnoreCase)))
                    return false;
                byte disposition = 1;
                if (remove && !SetFileInformationByHandle(handle, 4, ref disposition, 1))
                    throw new Win32Exception(Marshal.GetLastWin32Error(), path);
                return true;
            }
        }
    }
}
