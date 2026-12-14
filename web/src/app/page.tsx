"use client";
import { useState } from "react";
import Auth from "@/components/Auth";
import Chat from "@/components/Chat";

export default function Home() {
  const [user, setUser] = useState<{ id: string; username: string } | null>(null);
  if (!user) return <Auth onAuth={setUser} />;
  return <Chat username={user.username} />;
}