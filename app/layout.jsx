import "./globals.css";
import { AuthProvider } from "@/components/AuthContext";
import Navbar from "@/components/Navbar";

export const metadata = {
  title: "SecureStream | AES-128 Encrypted HLS & Agentic AI Governance",
  description:
    "End-to-end cryptographic live streaming platform with RTMP ingestion auth, AES-128-CBC HLS packaging, OpenCV AI moderation, and Agentic LLM governance.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F4F7FA] text-[#022F56] antialiased light-grid-bg">
        <AuthProvider>
          <Navbar />
          <main className="mx-auto max-w-[1440px] px-3 py-5 sm:px-6 sm:py-6">{children}</main>
        </AuthProvider>
      </body>
    </html>
  );
}
