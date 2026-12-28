# Carousel Studio

AI-powered seamless carousel designer and 9:16 auto-slicer. Runs on this computer; open it in your browser.

## Start / stop
```powershell
.\setup.ps1   # once: installs and builds
.\start.ps1   # starts the app and opens http://localhost:5188
.\stop.ps1    # stops it (projects are auto-saved)
```

## AI keys (optional) — in the `.env` file
| Key | What it enables |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude art direction (whole-carousel concept, layout, copy) and the AI composition review (faces, products, seams, balance) |
| `OPENAI_API_KEY` | AI image generation: the continuous panorama, and "regenerate this area / slide" |

Restart the app after editing `.env`. Keys stay on the server and are never sent to the browser.
Without keys everything else works: upload a panorama, templates, editing, live checks, slicing, export.

## How it works
- One canvas = N slides × 1080 × 1920. Text, logos and shapes are editable layers on top of the image.
- The same renderer draws the editor, the previews and the export, so slices match what you see.
- Export renders the full canvas, the server (sharp) cuts it at exact 1080-px boundaries and runs quality control:
  exact size, order, no gaps/overlaps, no stretching, seams and pixel-identical reassembly (PNG).
- AI panorama: ≤ 5 slides are painted in one pass; wider carousels are out-painted in overlapping sections and blended.

## Development
```powershell
npm test            # engine + API tests (uses a test image provider, no keys)
node tests/e2e.mjs  # real-browser walkthrough with screenshots in tests/output
npm run typecheck
```
Image providers live in `server/ai/providers/` — add one by implementing `ImageProvider` and registering it in `index.ts`.
