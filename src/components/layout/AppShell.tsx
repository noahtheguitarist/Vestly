import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { MobileTabBar } from "./MobileTabBar";
import { ChatWidget } from "@/components/chat/ChatWidget";
import { PageContextProvider } from "@/lib/page-context";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <PageContextProvider>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex min-h-screen flex-1 flex-col">
          <TopBar />
          <main className="flex-1 px-4 pb-24 pt-4 md:px-6 md:pb-8 md:pt-6">{children}</main>
        </div>
      </div>
      <MobileTabBar />
      <ChatWidget />
    </PageContextProvider>
  );
}
