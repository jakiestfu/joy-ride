# Third-party notices

## MIT-licensed code

The following components are included in Joy Ride. The MIT license below applies
to both.

- [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation),
  commit `a2d292931f19d9b3b9f564e23e6c32729d2121c3`;
  adapted in `packages/engine/src/rendering/webgl-fluid/solver.ts`.
- [Engine_Sim](https://github.com/YigitSalihEmecen/Engine_Sim),
  commit `c3ff61031050f1fc280a864f4bb445f30aeaa0a3`;
  adapted in `packages/engine/src/vendor/engine-sim/`.

```text
Copyright (c) 2017 Pavel Dobryakov
Copyright (c) Yigit Salih Emecen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Inter font

Inter Latin variable font, from `@fontsource-variable/inter` 5.3.0.

```text
Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## Audio

Shipped recordings live in `packages/engine/src/assets/audio/default/`.
This section is the single source for their licensing and attribution. The
project's MIT license does not replace a recording's separate license.
All shipped derivatives are also converted to mono, loudness matched, peak
limited, and encoded as 64 kbps Opus. Source masters in `default/source/` are
also compressed as Opus (80 kbps mono or 96 kbps stereo), are excluded from
bundles, and retain the same licenses.

### Recorded effects

| File                                                      | Creator and source                                                                                                          | License                                                                 | Changes                                                                                                                                                                                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `collision.opus`                                          | “MTLimpt_Metal Impact Medium Bang Resonate x17” by [harrisonlace](https://freesound.org/people/harrisonlace/sounds/798843/) | [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) | 750 ms excerpt from the public HQ MP3 preview, converted to mono, level adjusted, and faded at the end.                                                                                                                     |
| `fire.opus`                                               | “Fire Crackling 01.wav” by [kingsrow](https://freesound.org/people/kingsrow/sounds/181563/)                                 | [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) | Seconds 4–12 of the public HQ MP3 preview, converted to mono, DC removed, level adjusted, and circularly crossfaded into a 7.9-second loop.                                                                                 |
| `gunfire.opus`                                            | “mp 38 schmeisser (Variations) WW2.wav” by [Lubini](https://freesound.org/people/Lubini/sounds/338046/)                     | [CC BY 4.0 International](https://creativecommons.org/licenses/by/4.0/) | 450 ms excerpt from the public HQ MP3 preview, converted to mono, level adjusted, and faded at the end.                                                                                                                     |
| `ricochet.opus`                                           | “Ricochet 3_2.wav” by [Benboncan](https://freesound.org/people/Benboncan/sounds/78092/)                                     | [CC BY 4.0 International](https://creativecommons.org/licenses/by/4.0/) | Public HQ MP3 preview converted to mono, level adjusted, and faded at the end. Pitch varies during playback.                                                                                                                |
| `tires.opus` and its unbundled master `source/tires.opus` | “Screeching Tires #1” by [Dorian Clair / BigSoundBank](https://bigsoundbank.com/screeching-tires-1-s2368.html)              | [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) | Source compressed as Opus. The prepared loop extracts seconds 0.981–1.4505, removes DC, applies a 40 ms circular crossfade with level compensation, and is encoded as 64 kbps Opus. Pitch and filters vary during playback. |

### Generated effects

`boost.opus`, `crush.opus`, and `explosion.opus` were generated using Stability
AI's hosted Stable Audio 3 service. Their use is subject to the applicable
[Stability AI terms](https://stability.ai/terms-of-service) and
[hosted-audio usage policy](https://kb.stability.ai/knowledge-base/stable-audio-commerical-and-usage-licensing).
They are not labelled CC0. The original prompts, seeds, generation IDs, dates,
and file hashes are preserved in `default/processing.json`.

The approved recordings are stored as compressed Opus masters. Original input
hashes and generation provenance are retained. Shipped derivatives receive the
same loudness and encoding preparation described above.
The explosion is also played at a higher pitch for rocket launch. Synthesized engine, horn, shutdown, flame, rocket
exhaust, and ghost sounds contain no external sound recording.
