"""Check rendered streams against the generated three-tone OBS fixture."""
from pathlib import Path
from array import array
from math import cos, sin, pi, hypot
from subprocess import check_output
import sys

base = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1])
ffmpeg = base / "tools" / "ffmpeg.exe"


def spectrum(name, index):
    raw = check_output([str(ffmpeg), "-v", "error", "-ss", "0.4", "-i",
                        str(folder / (name + ".mp4")), "-map", f"0:a:{index}",
                        "-t", "1", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"])
    samples = array("f", raw)
    assert len(samples) == 8000
    def magnitude(freq):
        phase = 2 * pi * freq / 8000
        return 2 * hypot(sum(x * cos(phase*i) for i,x in enumerate(samples)),
                         sum(x * sin(phase*i) for i,x in enumerate(samples))) / len(samples)
    return [round(magnitude(freq), 5) for freq in (440,880,1320)]


for name, channel, expected in (
    ("mix",0,[1,.5,0]), ("split",0,[1,0,0]), ("split",1,[0,.5,0]),
    ("muted",0,[1,0,0]), ("solo",0,[0,.5,0])
):
    values = spectrum(name,channel)
    print(name, channel, values)
    for amp, gain in zip(values,expected):
        if not gain:
            assert amp < 0.001, "unexpected tone"
        else:
            assert 0.065*gain < amp < 0.15*gain, "unexpected gain"
    if name=="mix":
        assert 0.45<values[1]/values[0]<0.55

