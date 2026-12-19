"""Read installed TFStudio versions from both views of the Windows uninstall registry."""


def registrations():
    import winreg

    result = {}
    uninstall = r"Software\Microsoft\Windows\CurrentVersion\Uninstall"
    for hive_name, hive in (("user", winreg.HKEY_CURRENT_USER), ("machine", winreg.HKEY_LOCAL_MACHINE)):
        for view in (winreg.KEY_WOW64_32KEY, winreg.KEY_WOW64_64KEY):
            try:
                root = winreg.OpenKey(hive, uninstall, access=winreg.KEY_READ | view)
            except FileNotFoundError:
                continue
            with root:
                for index in range(winreg.QueryInfoKey(root)[0]):
                    name = winreg.EnumKey(root, index)
                    with winreg.OpenKey(root, name) as key:
                        values = dict(winreg.EnumValue(key, i)[:2] for i in range(winreg.QueryInfoKey(key)[1]))
                    if str(values.get("DisplayName", "")).casefold().split(" ")[0] == "tfstudio":
                        # HKCU has keys exposed through both registry views.
                        result[(hive_name, name, values.get("UninstallString"))] = {
                            "scope": hive_name, "key": name, "version": values.get("DisplayVersion"),
                            "dir": values.get("InstallLocation", ""), "uninstall": values.get("UninstallString", ""),
                            "binary": values.get("MainBinaryName", ""), "mainSha256": values.get("MainSHA256", ""),
                        }
    return list(result.values())
