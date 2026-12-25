"""Verify sequence smoke output using FFmpeg samples, without changing recordings."""
from pathlib import Path
from array import array
from subprocess import check_output
from math import cos,sin,pi,hypot
import sys
base=Path(__file__).resolve().parents[1]
folder=Path(sys.argv[1])
file=folder/"layers.mp4"
def sample(t,*args):
    return check_output([str(base/"tools"/"ffmpeg.exe"),"-v","error","-ss",str(t),"-i",str(file),*args,"-"])
def color(t):
    return tuple(sample(t,"-frames:v","1","-vf","crop=8:8:20:20,scale=1:1","-pix_fmt","rgb24","-f","rawvideo"))
for t,expected in [(0.1,False),(.55,True),(1.3,False)]:
    r,g,b=color(t)
    print("overlay",t,r,g,b)
    assert (r>220 and b>220 and g<40)==expected
for t,expected in [(.1,False),(.7,True),(1.65,False)]:
    raw=sample(t,"-t","0.2","-vn","-ac","1","-ar","8000","-f","f32le")
    samples=array("f",raw)
    def amp(freq):
        k=2*pi*freq/8000
        return 2*hypot(sum(x*cos(k*i) for i,x in enumerate(samples)),sum(x*sin(k*i) for i,x in enumerate(samples)))/len(samples)
    print("tone",t,amp(1700))
    assert max(amp(f) for f in (440,880,1320))<.002
    assert .035<amp(1700)<.08 if expected else amp(1700)<.002

# Compare the upper visible portion of the picture-in-picture track to its source.
def inset(t):
    return sample(t,"-frames:v","1","-vf","crop=576:448:960:480,scale=72:56","-pix_fmt","gray","-f","rawvideo")
def expected_frame(t):
    return check_output([str(base/"tools"/"ffmpeg.exe"),"-v","error","-ss",str(t),"-i",str(folder/"square.mp4"),"-frames:v","1","-vf","scale=576:576,crop=576:448:0:0,scale=72:56","-pix_fmt","gray","-f","rawvideo","-"])
for t in (.7,1.2):
    err=sum(abs(x-y) for x,y in zip(inset(t),expected_frame(t-.6)))/(72*56)
    print("second track",t,err)
    assert err<10

file=folder/"adjusted.mp4"
def avg(t):
    rgb=sample(t,"-frames:v","1","-pix_fmt","rgb24","-f","rawvideo")
    assert rgb and rgb[0::3]==rgb[1::3]==rgb[2::3]
    return sum(rgb)/len(rgb)
start,mid,end=map(avg,[0,1,1.93])
print("graded fade", start,mid,end)
assert mid>start+15 and mid>end+15

file=folder/"masks.mp4"
def detail(t,x):
    buf=sample(t,"-frames:v","1","-vf",f"crop=540:420:{x}:320","-pix_fmt","gray","-f","rawvideo")
    assert len(buf)==540*420
    changes=[abs(a-b) for a,b in zip(buf,buf[1:])]
    return sum(changes)/len(changes),sum(x>4 for x in changes)
for x in [50,690]:
    before=detail(.1,x)
    active=detail(.4,x)
    print("mask",x,before,active)
    assert active[1]<before[1]
for t,active in [(.1,False),(.4,True),(.8,False)]:
    rgb=sample(t,"-frames:v","1","-vf","crop=500:400:1350:340","-pix_fmt","rgb24","-f","rawvideo")
    assert len(rgb)==600000
    coverage=sum(r>230 and b>230 and g<20 for r,g,b in zip(rgb[::3],rgb[1::3],rgb[2::3]))/200000
    print(t,coverage)
    assert (coverage>.99)==active
print("timed censorship passed")
