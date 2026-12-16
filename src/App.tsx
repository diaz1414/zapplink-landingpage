import { useEffect, useRef } from 'react';
import HeroOcean from './components/HeroOcean';
import { siteConfig } from './config/site';

function ArrowUpRight() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
      <path d="M5.5 14.5 14 6m0 0H6.5M14 6v7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArrowRight() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
      <path d="M3.75 10h12.5m0 0-5-5m5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArrowLeft() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
      <path d="M16.25 10H3.75m0 0 5 5m-5-5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
      <path d="m12 2 1.8 7.2L21 11l-7.2 1.8L12 20l-1.8-7.2L3 11l7.2-1.8L12 2Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" fill="currentColor" />
    </svg>
  );
}

function TerminalIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
      <rect x="3" y="4" width="18" height="16" rx="2" stroke="currentColor" strokeWidth="1.4" />
      <path d="m7 9 3 3-3 3m6 0h4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LayersIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
      <path d="m12 3 9 5-9 5-9-5 9-5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

const features = [
  {
    number: '01',
    icon: SparkIcon,
    title: 'Start for free',
    description:
      'New accounts start with one server slot, so you can bring a project online from day one.',
  },
  {
    number: '02',
    icon: TerminalIcon,
    title: 'Choose your runtime',
    description:
      'Run Node.js, Python, or Bun from the same straightforward client area.',
  },
  {
    number: '03',
    icon: LayersIcon,
    title: 'One place to manage',
    description:
      'Keep your servers, account settings, and support together in one place.',
  },
];

function HomeHero() {
  const motionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const motionGroup = motionRef.current;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!motionGroup || !finePointer || reducedMotion) return;

    let frame = 0;
    let pointerX = 0;
    let pointerY = 0;

    const applyPosition = () => {
      frame = 0;
      motionGroup.style.setProperty('--tilt-x', `${pointerY * -2.4}deg`);
      motionGroup.style.setProperty('--tilt-y', `${pointerX * 3.4}deg`);
      motionGroup.style.setProperty('--shift-x', `${pointerX * 8}px`);
      motionGroup.style.setProperty('--shift-y', `${pointerY * 5}px`);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerX = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1));
      pointerY = Math.max(-1, Math.min(1, (event.clientY / window.innerHeight) * 2 - 1));
      if (!frame) frame = window.requestAnimationFrame(applyPosition);
    };

    const resetPosition = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      motionGroup.style.setProperty('--tilt-x', '0deg');
      motionGroup.style.setProperty('--tilt-y', '0deg');
      motionGroup.style.setProperty('--shift-x', '0px');
      motionGroup.style.setProperty('--shift-y', '0px');
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('blur', resetPosition);
    document.documentElement.addEventListener('mouseleave', resetPosition);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('blur', resetPosition);
      document.documentElement.removeEventListener('mouseleave', resetPosition);
    };
  }, []);

  return (
    <main className="home-hero relative isolate flex min-h-[100svh] items-center justify-center overflow-hidden" id="top">
      <HeroOcean className="hero-ocean" />
      <div className="home-shade pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="hero-grain pointer-events-none absolute inset-0" aria-hidden="true" />

      <div className="home-lockup relative z-10 flex flex-col items-center px-4 text-center">
        <div className="home-motion-group" ref={motionRef}>
          <div className="home-brand-row flex items-center justify-center">
            <a href="/about" className="home-logo-link" aria-label="Open the Zapplink About page">
              <img src={siteConfig.logo} alt="Logo Zapplink" className="home-logo-image intro-logo" />
            </a>
            <h1 className="home-wordmark intro-wordmark">Zapplink</h1>
          </div>
          <div className="home-tagline-row intro-tagline mt-5 flex items-center gap-3 sm:mt-7 sm:gap-5">
            <span aria-hidden="true" className="home-tagline-rule" />
            <p className="home-tagline">Where ideas go live.</p>
            <span aria-hidden="true" className="home-tagline-rule" />
          </div>
        </div>
      </div>
    </main>
  );
}

function AboutPage() {
  const heroTrackRef = useRef<HTMLDivElement>(null);
  const heroSectionRef = useRef<HTMLElement>(null);
  const heroSceneRef = useRef<HTMLDivElement>(null);
  const heroForegroundRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = heroTrackRef.current;
    const section = heroSectionRef.current;
    const scene = heroSceneRef.current;
    const foreground = heroForegroundRef.current;
    if (!track || !section || !scene || !foreground) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let frame = 0;
    const updateSubmerge = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const travel = Math.max(track.offsetHeight - section.offsetHeight, 1);
        const rawProgress = Math.max(0, Math.min(1, (window.scrollY - track.offsetTop) / travel));
        const progress = rawProgress * rawProgress * (3 - 2 * rawProgress);

        scene.style.transform = `translate3d(0, ${progress * 100}px, 0) scale(${1 - progress * 0.06})`;
        scene.style.opacity = String(1 - progress * 0.72);
        foreground.style.transform = `translate3d(0, ${progress * 54}px, 0) scale(${1 - progress * 0.025})`;
        foreground.style.opacity = String(1 - progress * 0.68);
      });
    };

    updateSubmerge();
    window.addEventListener('scroll', updateSubmerge, { passive: true });
    window.addEventListener('resize', updateSubmerge);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', updateSubmerge);
      window.removeEventListener('resize', updateSubmerge);
    };
  }, []);

  useEffect(() => {
    document.title = 'About Zapplink — Free Hosting for Your Ideas';
  }, []);

  return (
    <main>
      <div className="about-hero-track" ref={heroTrackRef}>
        <section className="hero-section about-hero sticky top-0 isolate flex flex-col overflow-hidden" id="top" ref={heroSectionRef}>
          <div className="about-hero-scene" ref={heroSceneRef}>
            <HeroOcean className="hero-ocean" />
            <div className="hero-shade pointer-events-none absolute inset-0" aria-hidden="true" />
            <div className="hero-grain pointer-events-none absolute inset-0" aria-hidden="true" />
          </div>

          <div className="about-hero-foreground" ref={heroForegroundRef}>
          <header className="site-header relative z-20 mx-auto flex w-full max-w-[1440px] items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
          <a href="/" className="brand-link inline-flex items-center gap-3" aria-label="Back to Zapplink home">
            <img src={siteConfig.logo} alt="" className="brand-icon size-9 object-contain sm:size-10" />
            <span className="brand-name">Zapplink</span>
          </a>

          <nav className="flex items-center gap-2 sm:gap-3" aria-label="Primary navigation">
            <a
              href={siteConfig.links.repository}
              target="_blank"
              rel="noreferrer"
              className="nav-link hidden sm:inline-flex"
            >
              GitHub <ArrowUpRight />
            </a>
            <a href={siteConfig.links.clientArea} className="header-cta">
              <span>Client area</span>
              <ArrowUpRight />
            </a>
          </nav>
          </header>

        <div className="hero-content relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-5 pb-24 pt-10 text-center sm:px-8 sm:pb-28">
          <div className="intro intro-1 inline-flex items-center gap-2.5 rounded-full border border-white/20 bg-[#120f16]/35 px-3.5 py-2 backdrop-blur-md sm:px-4">
            <span className="status-dot" aria-hidden="true" />
            <span className="eyebrow-text">Free hosting · Built for creators</span>
          </div>

          <div className="brand-lockup intro intro-2 mt-8 flex items-center justify-center gap-3 sm:mt-9 sm:gap-5">
            <img src={siteConfig.logo} alt="" className="hero-logo shrink-0 object-contain" />
            <h1 className="hero-wordmark">Zapplink</h1>
          </div>

          <div className="tagline-row intro intro-3 mt-5 flex items-center gap-3 sm:mt-7 sm:gap-5">
            <span aria-hidden="true" className="tagline-rule" />
            <p className="tagline">A home for ideas in motion</p>
            <span aria-hidden="true" className="tagline-rule" />
          </div>

          <p className="hero-description intro intro-4 mt-6 max-w-[33rem] px-2 text-sm leading-7 text-white/80 sm:mt-7 sm:text-base sm:leading-8">
            Run Node.js, Python, and Bun projects from one simple panel. Start with an idea and see where it can take you.
          </p>

          <div className="intro intro-5 mt-8 flex w-full flex-col items-center justify-center gap-3 sm:mt-9 sm:w-auto sm:flex-row">
            <a href={siteConfig.links.clientArea} className="button-primary group w-full sm:w-auto">
              Open client area
              <span className="button-arrow transition-transform duration-300 group-hover:translate-x-1"><ArrowRight /></span>
            </a>
            <a
              href={siteConfig.links.repository}
              target="_blank"
              rel="noreferrer"
              className="button-secondary w-full sm:w-auto"
            >
              View project on GitHub <ArrowUpRight />
            </a>
          </div>

          <div className="runtime-list intro intro-6 mt-8 flex flex-wrap items-center justify-center gap-2.5 sm:mt-10">
            {siteConfig.runtimes.map((runtime) => (
              <span className="runtime-chip" key={runtime}>{runtime}</span>
            ))}
          </div>

          <a href="#about" className="scroll-cue intro intro-6 absolute bottom-7 left-1/2 inline-flex -translate-x-1/2 flex-col items-center gap-2 sm:bottom-9" aria-label="Scroll to learn about Zapplink">
            <span>Discover Zapplink</span>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-4">
              <path d="m3.5 6 4.5 4.5L12.5 6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
          </div>
          </div>
        </section>
      </div>

      <section className="about-section relative overflow-hidden px-5 py-20 sm:px-8 sm:py-28 lg:px-12" id="about">
        <div className="section-glow pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl">
          <div className="section-heading grid gap-7 md:grid-cols-[0.8fr_1.2fr] md:items-end md:gap-12">
            <div>
              <p className="section-kicker">About Zapplink <span /> 01 / 02</p>
              <h2 className="section-title mt-5 max-w-[14ch]">Made for what you build.</h2>
            </div>
            <p className="section-intro max-w-[36rem] md:justify-self-end">
              Zapplink makes it easier to get a project up and running. Manage the essentials in one panel and keep your attention on what you are building.
            </p>
          </div>

          <div className="feature-grid mt-12 grid gap-3 md:mt-16 md:grid-cols-3">
            {features.map(({ number, icon: Icon, title, description }) => (
              <article className="feature-card group" key={number}>
                <div className="flex items-start justify-between">
                  <span className="feature-icon"><Icon /></span>
                  <span className="feature-number">{number}</span>
                </div>
                <h3 className="mt-9 text-lg font-medium tracking-[-0.025em] text-[#fffaf5] sm:text-xl">{title}</h3>
                <p className="mt-3 max-w-[27rem] text-sm leading-6 text-white/55">{description}</p>
                <span className="feature-card-line" aria-hidden="true" />
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="closing-section px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
        <div className="closing-panel relative mx-auto flex max-w-6xl flex-col gap-8 overflow-hidden px-6 py-9 sm:px-10 sm:py-12 md:flex-row md:items-center md:justify-between">
          <div className="closing-light pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="relative">
            <p className="section-kicker">Ready for what is next <span /> 02 / 02</p>
            <h2 className="closing-title mt-4 max-w-[18ch]">Your next project starts here.</h2>
          </div>
          <a href={siteConfig.links.clientArea} className="button-primary group relative shrink-0">
            Open client area
            <span className="button-arrow transition-transform duration-300 group-hover:translate-x-1"><ArrowRight /></span>
          </a>
        </div>
      </section>

      <footer className="site-footer px-5 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 py-6 sm:flex-row sm:items-center sm:justify-between">
          <a href="/" className="footer-brand inline-flex items-center gap-2.5" aria-label="Back to Zapplink home">
            <img src={siteConfig.logo} alt="" className="size-7 object-contain" />
            <span>Zapplink</span>
            <span className="footer-year">© {new Date().getFullYear()}</span>
          </a>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-white/45">
              <a href="/" className="footer-back inline-flex items-center gap-2 transition-colors hover:text-white">
                <ArrowLeft /> Back
              </a>
            <a href={siteConfig.links.repository} target="_blank" rel="noreferrer" className="footer-link transition-colors hover:text-white">
              GitHub <ArrowUpRight />
            </a>
            <span className="footer-credit">
              Developed by{' '}
              <a href={siteConfig.links.developer} target="_blank" rel="noreferrer">diaww.dev</a>
            </span>
          </div>
        </div>
      </footer>
    </main>
  );
}

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return path === '/about' ? <AboutPage /> : <HomeHero />;
}
