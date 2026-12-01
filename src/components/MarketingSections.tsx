import { useState } from 'react';
import { ArrowRight, Headphones } from 'lucide-react';

export function MarketingHero() {
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  return (
    <section className="mx-auto max-w-6xl px-4 pt-8 pb-6 sm:px-6 sm:pt-14 sm:pb-10">
      <div className="grid grid-cols-1 items-stretch gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col justify-between lg:col-span-6">
          <div>
            <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
              Urdu &amp; Arabic Speech Studio
            </p>
            <h1
              className="font-display mt-3 text-[clamp(2rem,4vw,3.35rem)] font-semibold leading-[1.12] tracking-tight text-[#18181B]"
              style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
            >
              Word-for-word Urdu &amp; Arabic transcription, built for long recordings.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#57534E] sm:mt-5 sm:text-base">
              Transcribe lectures, bayans, interviews, and archival audio up to 300 MB in 10-minute
              windows—preserving exact spoken sequence, Arabic-only harakaat, and pure Perso-Arabic
              script with zero server audio retention.
            </p>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-4 sm:mt-8 sm:gap-5">
            <a
              href="#upload"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F5C4D] px-6 text-sm font-medium text-white transition-colors duration-150 hover:bg-[#0B463A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F5C4D] whitespace-nowrap shrink-0"
            >
              <span>Upload Audio Now</span>
              <ArrowRight className="h-4 w-4" />
            </a>

            <a
              href="#capabilities"
              className="inline-flex min-h-[44px] items-center px-1 text-sm font-medium text-[#18181B] underline decoration-[#D6D1C7] underline-offset-4 transition-colors duration-150 hover:text-[#0F5C4D] hover:decoration-[#0F5C4D] whitespace-nowrap shrink-0"
            >
              See Script Standards
            </a>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="h-full overflow-hidden rounded-2xl border border-[#E6E3DC] bg-[#F2EFE9]">
            {heroImgFailed ? (
              <div className="flex aspect-[4/3] h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#F2EFE9] to-[#E6E3DC] p-8 text-center">
                <Headphones className="h-8 w-8 text-[#0F5C4D]" />
                <p className="font-display text-lg font-medium text-[#18181B]">
                  Kitabat Transcription Desk
                </p>
              </div>
            ) : (
              <img
                src="/src/assets/images/hero_kitabat_studio_1796110332796.jpg"
                alt="Minimalist studio desk with broadcast microphone, archival notebook, and fountain pen"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="aspect-[4/3] h-full w-full object-cover"
              />
            )}
          </div>
        </div>
      </div>

      {/* Full-width 4-column specification strip below hero split */}
      <div className="mt-8 grid grid-cols-2 gap-5 border-y border-[#E6E3DC] py-5 sm:mt-10 sm:gap-6 sm:py-6 md:grid-cols-4">
        <div>
          <p className="font-mono text-lg font-semibold tabular-nums text-[#18181B] sm:text-xl">
            300 MB
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Max file size (MP3, WAV, M4A, OGG, FLAC)
          </p>
        </div>
        <div>
          <p className="font-mono text-lg font-semibold tabular-nums text-[#18181B] sm:text-xl">
            10 min
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Windowed offset slicing with failover
          </p>
        </div>
        <div>
          <p className="font-mono text-lg font-semibold tabular-nums text-[#18181B] sm:text-xl">
            0%
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Devanagari permitted (regex verified)
          </p>
        </div>
        <div>
          <p className="font-mono text-lg font-semibold tabular-nums text-[#18181B] sm:text-xl">
            90 days
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Per-account text history auto-expiry
          </p>
        </div>
      </div>
    </section>
  );
}

export function MarketingShowcase() {
  const [showcaseImgFailed, setShowcaseImgFailed] = useState(false);

  return (
    <>
      {/* Asymmetric Capabilities Bento */}
      <section
        id="capabilities"
        className="mx-auto mt-12 max-w-6xl border-t border-[#E6E3DC] px-4 pt-10 sm:mt-14 sm:px-6 sm:pt-12"
      >
        <div className="mb-8 max-w-2xl">
          <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
            Built for Verbatim Accuracy
          </p>
          <h2
            className="font-display mt-2 text-2xl font-semibold tracking-tight text-[#18181B] sm:text-3xl"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            Engineered around real Urdu &amp; Arabic editorial standards
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Wide Marquee Card: Live Script Sample */}
          <div className="rounded-2xl border border-[#E6E3DC] bg-white p-5 sm:p-8 lg:col-span-7">
            <p className="text-xs font-medium text-[#57534E]">
              01. Arabic Harakaat &amp; Pure Urdu Script Discipline
            </p>
            <h3 className="mt-2 text-lg font-semibold text-[#18181B]">
              Diacritics on Arabic citations only—clean Nastaliq for Urdu prose
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
              Standard speech tools frequently mix Devanagari characters or scatter unnecessary
              diacritics across Urdu words. Kitabat applies full tashkeel strictly to Arabic phrases
              while rendering Urdu in clean Perso-Arabic orthography.
            </p>

            <div
              dir="rtl"
              lang="ur"
              className="mt-6 rounded-xl border border-[#E6E3DC] bg-[#FAF9F6] px-4 py-4 text-right sm:px-5 sm:py-5"
            >
              <p className="font-urdu text-[18px] leading-[2.2] text-[#18181B] sm:text-[20px]">
                <span className="text-[#0F5C4D]">بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِیْمِ۔</span>{' '}
                آج کی مجلس میں ہم دل کی صفائی اور اخلاصِ نیت کے موضوع پر گفتگو کریں گے، جیسا کہ
                قرآنِ کریم میں ارشاد فرمایا گیا ہے:{' '}
                <span className="text-[#0F5C4D]">
                  اَلَا بِذِكْرِ اللّٰهِ تَطْمَئِنُّ الْقُلُوْبُ۔
                </span>
              </p>
            </div>
          </div>

          {/* Narrower Card: Ephemeral Storage & 8 MB Chunking */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6E3DC] bg-white p-5 sm:p-8 lg:col-span-5">
            <div>
              <p className="text-xs font-medium text-[#57534E]">
                02. Zero Persistent Audio Storage
              </p>
              <h3 className="mt-2 text-lg font-semibold text-[#18181B]">
                8 MB chunked streaming without server disk bloat
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                Large 300 MB recordings stream in 8 MB binary chunks so uploads never stall behind
                proxy limits. Temporary audio files are deleted immediately after processing—only
                your private text transcript remains in your account for 90 days.
              </p>
            </div>

            <div className="mt-6 space-y-3 border-t border-[#E6E3DC] pt-5 text-xs text-[#57534E]">
              <div className="flex items-center justify-between gap-4">
                <span>Chunked transfer ceiling</span>
                <span className="font-mono font-medium tabular-nums text-[#18181B]">300 MB</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Audio retention after completion</span>
                <span className="font-mono font-medium tabular-nums text-[#18181B]">0 seconds</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span>Account text history retention</span>
                <span className="font-mono font-medium tabular-nums text-[#18181B]">90 days</span>
              </div>
            </div>
          </div>

          {/* Second Row Left: Use Cases + Editorial Image */}
          <div className="overflow-hidden rounded-2xl border border-[#E6E3DC] bg-white lg:col-span-5">
            <div className="aspect-[4/3] w-full bg-[#F2EFE9]">
              {showcaseImgFailed ? (
                <div className="flex h-full w-full items-center justify-center bg-[#F2EFE9] text-sm text-[#57534E]">
                  Archival Audio &amp; Publishing
                </div>
              ) : (
                <img
                  src="/src/assets/images/showcase_archival_audio_1796110331974.jpg"
                  alt="Reference studio headphones next to classic clothbound literary volumes on travertine stone"
                  referrerPolicy="no-referrer"
                  onError={() => setShowcaseImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="p-5 sm:p-7">
              <p className="text-xs font-medium text-[#57534E]">03. Publishing &amp; Research</p>
              <h3 className="mt-1.5 text-lg font-semibold text-[#18181B]">
                Designed for scholars, editors &amp; media archives
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                Ideal for turning recorded dars, sermons, interviews, and literary talks into
                publishable Urdu manuscripts without losing original phrasing.
              </p>
            </div>
          </div>

          {/* Second Row Right: Reader & Export Workflow */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6E3DC] bg-white p-5 sm:p-8 lg:col-span-7">
            <div>
              <p className="text-xs font-medium text-[#57534E]">
                04. Click-to-Seek Reader &amp; Publication Exports
              </p>
              <h3 className="mt-2 text-lg font-semibold text-[#18181B]">
                Verify every paragraph against the original audio, then export cleanly
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                The persistent sticky player tracks your reading position across hours of audio.
                Click any Urdu paragraph to jump straight to that 10-minute segment, then copy full
                text or export directly to UTF-8 <span className="font-mono text-xs">.txt</span> or
                bidirectional RTL <span className="font-mono text-xs">.docx</span> configured for
                Noto Nastaliq Urdu.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 border-t border-[#E6E3DC] pt-6 sm:grid-cols-3">
              <div>
                <p className="text-sm font-semibold text-[#18181B]">2× &amp; 3× Parallel</p>
                <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                  Cuts 90-minute transcription down to a few minutes with automatic 503 model
                  failover.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-[#18181B]">Duplicate Proofread</p>
                <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                  Removes accidental single stutters while preserving deliberate rhetorical
                  repetition.
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-[#18181B]">RTL Word Export</p>
                <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                  Generates right-aligned DOCX documents with 2.2 line spacing so diacritics never
                  clip.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Concise FAQ Section */}
      <section
        id="faq"
        className="mx-auto mt-12 max-w-6xl border-t border-[#E6E3DC] px-4 pt-10 sm:mt-14 sm:px-6 sm:pt-12"
      >
        <div className="mb-8 max-w-2xl">
          <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">Common Questions</p>
          <h2
            className="font-display mt-2 text-2xl font-semibold tracking-tight text-[#18181B]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Technical &amp; privacy details
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">
              Are uploaded audio files stored on your servers?
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
              No. Temporary upload chunks are removed immediately after transfer, and the temporary
              Gemini Files resource is deleted automatically as soon as transcription finishes.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">
              How is my transcription history separated and retained?
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
              Text-only transcripts are isolated to your signed-in Google account for 3 months (90
              days) so you can access or export them securely across devices, and expire
              automatically afterward.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">
              How do you prevent Devanagari characters from appearing?
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
              Both the model system instruction and a strict client-side Unicode regex check
              (<span className="font-mono text-xs">[\u0900-\u097F]</span>) run on every window,
              retrying and stripping any stray Devanagari characters automatically.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#18181B]">
              What happens if the AI service hits high demand (503)?
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#57534E]">
              Each window uses jittered exponential backoff and automatic multi-model failover so
              demand spikes recover smoothly without losing your completed windows.
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
