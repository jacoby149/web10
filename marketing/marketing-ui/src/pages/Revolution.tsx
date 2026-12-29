import { ReliableImage } from '@web10/discover/image'
import { KeyRound, Network, Unlock } from 'lucide-react'
import { StatsBand } from '../components/StatsBand'
import { Button } from '../components/ui/button'
import { trackFunnel } from '../lib/analytics'
import { SOCIAL_ORIGIN } from '../lib/origins'

// D125: the classic "web10 Revolution" landing, at /revolution since the
// store became the home page (D128).
// Layout and type reference: the 2022 home/ sources at f3d695394.
// Keep the modern stats endpoint and the single social entry CTA.

const FEATURES = [
  {
    icon: Network,
    title: 'Peer to Peer',
    body: 'High speed experiences, connecting device to device via WebRTC datachannel technology.',
  },
  {
    icon: KeyRound,
    title: 'Own Your Data',
    body: "Bring your data with you across all the internet. Your data isn't stuck anymore, it's on your domain on your terms.",
  },
  {
    icon: Unlock,
    title: 'Data Freedom',
    body: 'Leverage web10 data with user consent. No more company gatekeeping to build integrated and relevant apps.',
  },
]

function Hero() {
  return (
    <section className="classic-hero flex min-h-[30rem] items-center bg-background px-6 py-20 sm:min-h-[36rem] sm:py-28 lg:min-h-[min(40rem,76svh)]">
      <div className="mx-auto flex max-w-5xl flex-col items-center text-center">
        <h1 className="font-classic-display text-[clamp(2.25rem,5.5vw,5rem)] font-normal uppercase leading-[1.08] tracking-[-0.025em]">
          The web10 <span className="block text-brand-300 md:inline">Revolution</span>
        </h1>
        <p className="mt-6 max-w-[36rem] text-balance text-lg leading-relaxed text-foreground sm:text-2xl">
          Use a web10 app. Sign up for an account. Get a domain name to
          start owning your photos, music, and data on the internet.
        </p>
        {/* Single entry CTA (operator, 25.11.2026: "should JUST be Enter web10
            social") — into the app; signup happens in the authenticator from
            there, the same way the navbar's "Open web10 social" works. */}
        <div className="mt-8 sm:mt-10">
          <Button asChild size="lg" variant="brand" className="h-12 rounded-sm px-8 tracking-wide active:bg-foreground" data-testid="classic-enter-cta">
            <a href={SOCIAL_ORIGIN} onClick={() => trackFunnel('enter_click')}>
              Enter web10 social
            </a>
          </Button>
        </div>
      </div>
    </section>
  )
}

function Features() {
  return (
    <section aria-label="About web10" className="px-6 py-12 sm:py-16 lg:py-20">
      <div className="mx-auto grid max-w-6xl gap-12 md:grid-cols-3 md:gap-8">
        {FEATURES.map((feature) => (
          <div key={feature.title} className="flex flex-col items-center gap-3 text-center">
            <feature.icon className="size-8 text-brand-300" strokeWidth={1.5} />
            <h2 className="font-classic-display text-lg uppercase tracking-wide text-foreground sm:text-2xl">
              {feature.title}
            </h2>
            <p className="max-w-[31ch] text-pretty text-lg leading-relaxed text-muted-foreground">
              {feature.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}

function Pledge() {
  return (
    <section aria-label="The 2022 pledge" className="classic-pledge px-6 py-12 sm:py-20">
      <figure className="mx-auto max-w-6xl">
        <blockquote className="max-w-prose text-base leading-relaxed text-foreground">
          We pledge to make an internet space in which users lead their
          internet destiny.
        </blockquote>
        <figcaption className="mt-4 text-foreground">
          <span className="block font-classic-display text-lg">— web10 Team</span>
          <span className="mt-3 block text-sm italic text-muted-foreground">2022</span>
        </figcaption>
      </figure>
    </section>
  )
}

// The 2022 team grid: square photos in three columns, the first member
// anchored left (NOT centered — operator memory of the original), one card
// per person, built to grow as the team did.
const TEAM = [
  {
    name: 'Jacob Hoffman',
    role: 'Founder, web10',
    img: '/founder-2022.jpg',
    alt: 'Jacob Hoffman, founder of web10',
  },
]

function Team() {
  return (
    <section className="bg-background px-6 py-16 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <h2 className="font-classic-display text-3xl text-foreground sm:text-4xl">
          Team
        </h2>
        <div className="mt-8 grid gap-8 sm:grid-cols-3">
          {TEAM.map((member) => (
            <div key={member.name} className="w-full max-w-72">
              <ReliableImage
                src={member.img}
                alt={member.alt}
                width={640}
                height={640}
                loading="lazy"
                className="aspect-square w-full rounded-sm object-cover"
              />
              <div className="mt-4">
                <h3 className="font-classic-display text-xl text-foreground">{member.name}</h3>
                <p className="mt-1 text-base text-muted-foreground">{member.role}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="classic-footer px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 text-sm text-muted-foreground sm:flex-row sm:justify-between">
        <span>&copy; {new Date().getFullYear()} web10</span>
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-4">
          <a href="/docs" className="hover:text-foreground">Docs</a>
          <a href="/docs/terms" className="hover:text-foreground">Terms</a>
          <a href="/docs/privacy" className="hover:text-foreground">Privacy</a>
          <a href="/docs/sdk" className="hover:text-foreground">SDK</a>
          <a href="/" className="hover:text-foreground">App Store</a>
          <a href={SOCIAL_ORIGIN} className="hover:text-foreground">Sign In</a>
          <a href="https://github.com/jacoby149/web10" className="hover:text-foreground">GitHub</a>
        </div>
      </div>
    </footer>
  )
}

function Revolution() {
  return (
    <div className="classic-surface min-h-screen bg-background">
      <main>
        <Hero />
        <div className="classic-paper">
          <Features />
        </div>
        <StatsBand />
        <div className="classic-paper">
          <Team />
        </div>
        <Pledge />
      </main>
      <Footer />
    </div>
  )
}

export default Revolution
