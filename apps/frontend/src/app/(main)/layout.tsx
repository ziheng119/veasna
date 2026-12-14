// src/app/(main)/layout.tsx

import TopNav from "@/components/shared/TopNav";
import AuthWrapper from "../wrappers/AuthWrapper";
import Footer from "@/components/shared/Footer";
import RealtimeConnection from "@/components/shared/RealtimeConnection";
import ClockWarning from "@/components/shared/ClockWarning";
import PageTransition from "@/components/shared/PageTransition";
import GuideTour from "@/components/guide/GuideTour";
import GuidePage from "@/components/guide/GuidePage";

export default async function MainLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {

  return (
    <>
      <AuthWrapper>
        {/* One screen tall: pages lay out their own scrolling panels (see PageLayout). */}
        {/* h-dvh, not h-screen: on phones and tablets it is the height left by the browser's own bars,
            so the page's sticky Save buttons are never under Safari's toolbar. */}
        {/* The app footer is left off station pages from lg, so the surface runs to the bottom. */}
        <div className="flex h-dvh flex-col lg:has-[[data-station-surface]]:[&>footer]:hidden">
          <TopNav/>
          <RealtimeConnection />
          <ClockWarning />
          {/* A station page split into queue and patient (StationSurface) fills the page edge to edge
              from lg, so drops the padding and max width. */}
          {/* relative: hidden screen-reader text (sr-only, absolutely placed) stays inside main
              instead of stretching the window below the footer. The gutter is kept so content
              doesn't shift sideways when a page becomes tall enough to scroll. */}
          <main className="relative flex-1 min-h-0 w-full overflow-y-auto [scrollbar-gutter:stable] bg-background px-3 py-4 md:px-6 md:py-5 lg:has-[[data-station-surface]]:p-0">
            <div className="mx-auto w-full max-w-[1600px] lg:h-full lg:has-[[data-station-surface]]:max-w-none">
              <PageTransition><GuidePage>{children}</GuidePage></PageTransition>
            </div>
          </main>
          <Footer />
        </div>
        <GuideTour />
      </AuthWrapper>
    </>
  );
}
