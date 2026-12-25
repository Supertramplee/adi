"""Keep the original local registration command pointing to the IAM module."""
from pathlib import Path
import runpy

if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parents[2] / "iam" / "config-center" / "setup-casdoor.py"), run_name="__main__")
