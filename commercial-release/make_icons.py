from PIL import Image, ImageDraw
from pathlib import Path
p=Path(__file__).resolve().parent/'assets'
p.mkdir(exist_ok=True)
im=Image.new('RGB',(1024,1024),'#173e39')
d=ImageDraw.Draw(im)
d.rounded_rectangle((248,168,776,856),radius=80,fill='white')
for a,b in [((368,336),(656,336)),((368,456),(656,456)),((368,576),(536,576))]:
 d.line([a,b],fill='#173e39',width=56)
d.line([(520,680),(592,752),(736,600)],fill='#19a889',width=64,joint='curve')
im.save(p/'icon-only.png')
s=Image.new('RGB',(2732,2732),'#173e39');s.paste(im.resize((620,620)),(1056,1056));s.save(p/'splash.png')
s.save(p/'splash-dark.png')
