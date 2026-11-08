"""Package only the loadable extension; do not include research or browser evidence."""
from pathlib import Path
import json,zipfile,hashlib
root=Path(__file__).resolve().parents[1]
source=root/'extension';manifest=json.loads((source/'manifest.json').read_text())
version=manifest['version'];dest=root/'dist'/f'meet-painel-apoio-{version}.zip';dest.parent.mkdir(exist_ok=True)
files=sorted(p for p in source.rglob('*') if p.is_file())
with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for p in files:
  info=zipfile.ZipInfo(p.relative_to(source).as_posix(),date_time=(1980,1,1,0,0,0));info.compress_type=zipfile.ZIP_DEFLATED;info.external_attr=0o644<<16;z.writestr(info,p.read_bytes())
result={'version':version,'path':str(dest.relative_to(root)),'bytes':dest.stat().st_size,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'files':[p.relative_to(source).as_posix() for p in files]}
out=root/'artifacts/extension/package.json';out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result,indent=2))
