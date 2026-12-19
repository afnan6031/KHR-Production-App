# KHR Production v24 — kya naya hai

## A) 4 fixes (aap ki list)
1. **Channel card ki chat mein image / video / audio / file** — ab Server wali chat jaisa composer (📎 button, drag & drop, upload progress). File Pixeldrain / ImgBB par jati hai, Supabase mein sirf link (text) save hota hai. **Koi SQL update nahi chahiye.**
2. **Image viewer** — image ab window ke andar fit hoti hai; Download / Open in browser / 100% / Close ki patti hamesha nazar aati hai (320×240 tak ki window par bhi test ki gayi). Image par click = asli size / fit.
3. **Download progress** — neeche kone mein patti: `139 KB / 1.01 MB (13%) · 243 KB/s · 4 sec baqi`, Rokein button ke saath. Har download (image, video, audio, file) isi se guzarta hai.
4. **Offline media** — jo image / audio ek baar khul gayi ya download hui wo device ke IndexedDB mein save ho jati hai (PC 1 GB, phone 300 MB tak; purani khud hat jati hain). Internet na ho to wahi copy dikhti hai. Settings → Security ke neeche "Offline storage" mein dekh aur saaf kar sakte hain.

Supabase: poora code check kiya — Supabase Storage kahin use nahi hota, sirf text / link jata hai (channel messages, tasks, profiles …).

## B) Naya "Video" tab (Voiceover ke neeche)
- **Script to Video** — script → Gemini awaaz → lafz-timing → map (camera zoom), tareekh (corner), jagah / border, logon ke portrait ya nameplate, taped photo cards (White House aur Capitol alag), 2-value graph / counter, quote card, "NOT RELATED" jaise stamps, route + jahaz, list, chapter title.
- **Voice to Video** — apni awaaz (mp3/wav/m4a/mp4) + text (khali ho to Gemini nikaal deta hai).
- **Image to Video** — tasveerein (Ken Burns), optional narration / music.
- **Long video → Shorts** — transcript → behtareen hisse → 9:16 clip + lafz-ba-lafz captions + graph / stamp / key phrase. Transcript khud paste kar sakte hain.
- Har mode mein switch: **SFX, 2D graphs, B-roll/tasveerein, Music, Captions**, rang (blue / red / archive / night), 16:9 ya 9:16, 720p / 1080p.
- Export: **MP4** (H.264 + AAC/Opus), **SRT**, **Word SRT**, **WAV mix**, **Plan JSON**.

### script likhne ka tareeqa
```
VOICEOVER:
Jo bolna hai wahi yahan.

VISUALS:
Jo sirf directions hain (ye kabhi bole nahi jate).
```
`# Heading` ya `CHAPTER: naam` chapter card banata hai (bola nahi jata).

## Kya check hua, kya nahi (sach)
| Cheez | Haal |
|---|---|
| Parser, entity rules, word-timing, plan, frames (node-canvas) | ✅ test hue (fixtures + frames dekhe) |
| Headless Chromium mein poori app: Voice→Video, Image→Video, Shorts (transcript ke saath), MP4 export (H.264 + Opus) | ✅ chale; MP4 ffprobe se check ki |
| Viewer layout, download progress, offline image | ✅ real browser mein check hue |
| **Windows par / aap ke RTX 2060 par** | ❌ **nahi** — export ki asli raftar wahi batayegi (yahan GPU nahi tha, isliye yahan ke time ka koi matlab nahi) |
| Gemini awaaz (Script mode), Gemini transcript / highlights | ❌ yahan key nahi thi — code likha hai, chala kar nahi dekha |
| Wikipedia / Commons se tasveer dhoondna | ❌ yahan internet nahi tha — nahi chala; na mile to nameplate lagta hai |
| Channel chat mein media (asli Supabase ke saath) | ❌ compile + wohi Composer jo Server mein chalta hai; asli login par nahi chalaya |
| AAC audio | Headless Chromium mein AAC nahi tha (Opus laga). Windows par AAC aana chahiye; na aaye to Opus MP4 — Premiere mein dikkat ho to WAV + MP4 alag import karein |

## Hadood (jo jhooth na bola jaye)
- Word-timing awaaz ki taqat se nikalti hai: aam taur par ±0.1–0.2 sec. Bohat shor / music wali audio mein kam sahi.
- Map zyada zoom par dhundla hota hai (offline relief image 4096px). Stylized look hai, satellite tiles nahi.
- Portraits sirf licensed (CC0 / PD / CC BY / CC BY-SA) aur naam barabar milne par; credit "Review → Credits" mein. Shak ho to nameplate. Apni tasveer upload hamesha behtar hai.
- Entity rules English ke liye hain (Roman Urdu / Urdu script abhi nahi).
- MP4 memory mein banti hai: 5–10 minute tak theek, usse lambi mein RAM badhegi.
- Shorts: video ki awaaz poori memory mein decode hoti hai; 2 GB / 120 minute se upar nahi.

## Tests chalane ke liye (developer)
```
npm i --no-save @napi-rs/canvas tsx
npx tsx tools/video-tests/t_script.ts      # script parser
npx tsx tools/video-tests/t_ent.ts         # entity detection
npx tsx tools/video-tests/render-test.ts   # frames /tmp/frames mein
```

## Security note
`src/lib/pixeldrain.ts` mein Pixeldrain API key ka fallback code mein likha hai — app ki file se nikal sakti hai. Pixeldrain par key badal (rotate) lein aur GitHub secret `VITE_PIXELDRAIN_API_KEY` hi rakhein.
