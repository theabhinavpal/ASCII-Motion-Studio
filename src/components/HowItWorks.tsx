const STEPS = [
  {
    number: '01.',
    title: 'Local Pixel Analysis',
    body: 'Your photograph is decoded directly on an offscreen HTML5 Canvas inside a background worker. Each cell averages its original RGB color and Rec. 709 brightness without uploading anything to a server.',
  },
  {
    number: '02.',
    title: 'Perceptual Character Mapping',
    body: 'Cell brightness maps across the typographic density ramp from heavy glyphs (@ # W $) down to delicate accents (: .). Every character retains the exact color of its region in your photograph.',
  },
  {
    number: '03.',
    title: 'Particle Assembly & Export',
    body: 'Pre-allocated typed arrays drive thousands of individual glyphs along eased trajectories at 60 FPS. Export the settled piece as a sharp PNG or record a 1080 × 1920 animation for social reels.',
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="mx-auto w-full max-w-[1120px] border-t border-white/[0.08] px-4 py-16 sm:px-6 lg:px-8"
    >
      <div className="mb-10 max-w-xl">
        <h2 className="font-pixel-display text-[17px] sm:text-[19px] font-bold tracking-[0.01em] text-[#f4f4f5]">
          How the transformation works
        </h2>
        <p className="mt-2.5 text-[15px] leading-relaxed text-zinc-400">
          Built with native browser Canvas, Web Workers, and typed particle buffers for smooth
          motion on desktop and mobile.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
        {STEPS.map((step) => (
          <div key={step.number} className="flex flex-col gap-2">
            <span className="font-pixel-display text-[12px] tabular-nums text-zinc-500">
              {step.number}
            </span>
            <h3 className="text-[16px] font-semibold text-[#f4f4f5]">{step.title}</h3>
            <p className="text-[14px] leading-[1.6] text-zinc-400">{step.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
