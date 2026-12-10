"""Install user launch agents for the localhost dashboard and its refresh."""
import os
import plistlib
import subprocess
from pathlib import Path

root=Path(__file__).resolve().parent
python=root/".venv"/"bin"/"python"
if not python.exists():
    raise SystemExit("Create .venv and install requirements.txt first.")
agents=Path.home()/"Library"/"LaunchAgents"
agents.mkdir(exist_ok=True)
domain=f"gui/{os.getuid()}"
for role,module,extra in (
    ("web","fed.server",{"KeepAlive":True}),
    ("update","fed.update",{"StartInterval":1800}),
):
    label=f"local.fed-dashboard.{role}"
    path=agents/(label+".plist")
    custom_env=Path.home()/".config"/"fed-dashboard"/"wisburg-token"
    # Shell expands the optional private credential at runtime without putting it in the plist.
    command='if [ -r "$1" ]; then WISBURG_API_KEY="$(cat "$1")"; export WISBURG_API_KEY; fi; shift; exec "$@"'
    spec={"Label":label,"WorkingDirectory":str(root),
          "ProgramArguments":["/bin/sh","-c",command,"fed-dashboard",str(custom_env),str(python),"-m",module],
          "RunAtLoad":True,"StandardOutPath":str(root/"data"/f"{role}.log"),
          "StandardErrorPath":str(root/"data"/f"{role}.error.log"),**extra}
    if path.exists():
        subprocess.run(["launchctl","bootout",f"{domain}/{label}"],capture_output=True)
    path.write_bytes(plistlib.dumps(spec))
    subprocess.run(["launchctl","bootstrap",domain,str(path)],check=True)
    print(f"Loaded {label}")
