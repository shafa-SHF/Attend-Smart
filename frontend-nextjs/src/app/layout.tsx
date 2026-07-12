import type { Metadata } from "next";
import { Outfit, Inter } from "next/font/google";
import "./globals.css";

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AttendSmart - Online Student Attendance System",
  description: "Secure, real-time student attendance management with QR Code scanning, GPS validation, and Biometric Liveness Verification.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full scroll-smooth antialiased">
      <body className={`${outfit.variable} ${inter.variable} font-sans min-h-full bg-[#F4F7FC] text-[#0D1B3E]`}>
        {children}
      </body>
    </html>
  );
}
