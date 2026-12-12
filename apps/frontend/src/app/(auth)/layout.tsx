export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="min-h-screen bg-muted/30 print:min-h-0 print:bg-white">
      <div className="mx-auto flex min-h-screen w-full max-w-[1200px] items-center justify-center px-4 py-8 print:min-h-0 print:items-start print:py-0">
        {children}
      </div>
    </main>
  );
}
