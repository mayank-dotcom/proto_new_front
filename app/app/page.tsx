import Image from "next/image";

export default function Home() {
  return (
    <main className="min-h-screen w-full">
      {/* Background Image - Full Screen */}
      <div className="fixed inset-0 z-0">
        <Image
          src="/rudra-assets/logo.png"
          alt="Background"
          fill
          className="object-cover"
          priority
        />
      </div>
      
      {/* Content (if needed) */}
      <div className="relative z-10">
        {/* Add content here */}
      </div>
    </main>
  );
}
