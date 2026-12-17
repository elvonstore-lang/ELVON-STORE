# ELVON GROUPE – Reels ad (project files)
- `ELVON_GROUPE_ad_1080x1920.mp4` – final export (1080x1920, 30fps, H.264 ~7 Mbps, AAC, -14 LUFS)
- `source/` – original video (untouched, nothing cut), UGREEN style reference, ELVON logos
- `timeline.py` – every title / SFX / flash time (== original video time)
- `make_overlays.py` – titles, pills, chips, logo bug, end card, red light (Cairo Black font in `fonts/`)
- `audio/make_audio.py` – synthesized music bed + impact/whoosh/pop/tick SFX; `build_audio.py` – voice cleanup, ducking, mix
- `build_video.py` – smooth cinematic zoom/drift, grade, overlays, flashes, end card, mux
Rebuild: `python3 make_overlays.py && python3 audio/make_audio.py && python3 build_audio.py && python3 build_video.py`
