# Static assets

Put every file the page uses here. `index.html` loads them by these exact
paths, so keep the names (or update the matching `src` in `index.html`).

```
static/
├── videos/                 One subfolder per sidebar section (named after its id)
│   ├── teaser/
│   │   └── teaser.mp4          Teaser at the top of the page (full width)
│   ├── abstract/               (empty, reserved)
│   ├── method/                 One subfolder per Methodology subtopic
│   │   ├── simulation_environment/
│   │   ├── atmospheric_turbulence/
│   │   │   ├── at1_pupil_kl_60x60.mp4          Fig. 2: circular-pupil KL, 250 modes
│   │   │   ├── at2_pupil_kl_reconstruction.mp4 Fig. 3: circular-pupil KL, 1000 modes
│   │   │   ├── at4_kl_reco_96_modes.mp4        Fig. 4: system-calibrated KL, 10x10 DM (96 modes)
│   │   │   └── at3_kl_dense_max_modes.mp4      Fig. 5: system-calibrated KL, 60x60 DM
│   │   ├── deformable_mirror/
│   │   └── wavefront_sensor/
│   ├── results/
│   │   ├── baseline.mp4        2-column grid (left)
│   │   ├── ours.mp4            2-column grid (right)
│   │   ├── result1.mp4         3-column grid
│   │   ├── result2.mp4         3-column grid
│   │   └── result3.mp4         3-column grid
│   └── bibtex/                 (empty, reserved)
├── images/
│   ├── og-image.png            Link-preview thumbnail (1200x630), site-wide
│   ├── teaser/
│   │   └── teaser-poster.jpg   Frame shown before the teaser video loads
│   ├── abstract/
│   ├── method/
│   │   └── method-overview.png Methodology figure
│   ├── results/
│   └── bibtex/
└── pdfs/
    └── paper.pdf               Linked from the "Paper" button
```

Folder names match the section `id`s in `index.html` (`#teaser`, `#abstract`,
`#method`, `#results`, `#bibtex`). If you add a section, add a folder with
the same name.

## Naming

- Lowercase, hyphens instead of spaces, no accents: `scene-01.mp4`, not `Scene 01 (final).MP4`.
- GitHub Pages is case-sensitive: `Ours.mp4` and `ours.mp4` are different files.

## Videos: format and size

The page autoplays the videos muted in a loop, so they must be MP4 with H.264
video and no audio. That's the only combination every browser (including
Safari on iPhone) plays automatically.

- Keep each file small: aim for **under 10 MB** (teaser) and **under 5 MB**
  (grid videos). GitHub rejects files over 100 MB and warns above 50 MB.
- Short clips (5–15 s) loop best.
- 720p is enough for grid videos; 1080p at most for the teaser.
- Don't use Git LFS: GitHub Pages doesn't serve LFS files.

Re-encode any video with [ffmpeg](https://ffmpeg.org/) (`brew install ffmpeg`):

```bash
# Teaser: max 1920 px wide, no audio, web-optimized
ffmpeg -i input.mov -vf "scale='min(1920,iw)':-2" -c:v libx264 -preset slow \
  -crf 26 -pix_fmt yuv420p -an -movflags +faststart static/videos/teaser/teaser.mp4

# Grid videos: max 1280 px wide, smaller file
ffmpeg -i input.mov -vf "scale='min(1280,iw)':-2" -c:v libx264 -preset slow \
  -crf 28 -pix_fmt yuv420p -an -movflags +faststart static/videos/results/ours.mp4

# Poster image from the first frame of the teaser
ffmpeg -i static/videos/teaser/teaser.mp4 -frames:v 1 -q:v 3 static/images/teaser/teaser-poster.jpg
```

A higher `-crf` gives a smaller file at lower quality (23–30 is a good range).
`-movflags +faststart` lets the video start playing before it has fully
downloaded. `-an` removes the audio track.

## Images

- Figures: PNG for diagrams, JPG or WebP for photos. Aim for under 500 KB each.
- Export figures at about 2x the width they display at (around 1600–2000 px).

The `.gitkeep` files only keep the empty folders in Git. Delete them once
the folder has real files.
