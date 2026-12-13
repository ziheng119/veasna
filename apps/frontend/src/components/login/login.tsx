// src/components/login/login.tsx

"use client";

import { loginUser } from "@/lib/api/user/loginUser";
import { useUserStore } from "@/stores/useUserStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { defaultPage } from "@/lib/permissions";

export default function Login() {
  const user = useUserStore((state) => state.user);
  const setUser = useUserStore((state) => state.setUser);
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Shown under the empty field, where the eye already is.
  const [missing, setMissing] = useState<"username" | "password" | null>(null);

  useEffect(() => {
    if (user?.token) {
      router.replace(defaultPage(user));
    }
  }, [user, router]);

  const handleSubmit = async () => {
    const normalizedUsername = username.trim();
    if (!normalizedUsername || !password) {
      const field = !normalizedUsername ? "username" : "password";
      setMissing(field);
      document.getElementById(field)?.focus();
      return;
    }
    setMissing(null);

    try {
      setIsSubmitting(true);
      const loggedInUser = await loginUser(normalizedUsername, password);
      setUser(loggedInUser);
      router.push(defaultPage(loggedInUser));
    } catch (error) {
      console.error(error);
      const message =
        error instanceof Error ? error.message : "Authentication failed";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      className="w-full max-w-md px-4"
      onSubmit={(e) => {
        e.preventDefault();
        handleSubmit();
      }}
    >
      <Card className="border-border/80 shadow-md">
        <CardHeader className="space-y-3 border-b border-border/70 pb-5">
          <CardTitle className="text-2xl"><h1>Welcome</h1></CardTitle>
          <CardDescription>
            Sign in to continue to VEASNA. Ask an admin if you need an account.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <Input
              id="username"
              value={username}
              onChange={(e) => { setUsername(e.target.value); if (missing === "username") setMissing(null); }}
              placeholder="Enter username"
              autoComplete="username"
              aria-invalid={missing === "username" || undefined}
              aria-describedby={missing === "username" ? "username-error" : undefined}
            />
            {missing === "username" && <p id="username-error" className="text-xs text-destructive">Enter your username.</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); if (missing === "password") setMissing(null); }}
              type="password"
              placeholder="Password"
              autoComplete="current-password"
              aria-invalid={missing === "password" || undefined}
              aria-describedby={missing === "password" ? "password-error" : undefined}
            />
            {missing === "password" && <p id="password-error" className="text-xs text-destructive">Enter your password.</p>}
          </div>

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? "Signing in..." : "Sign in"}
          </Button>

          <p className="text-center text-sm text-muted-foreground">
            Connecting another device?{" "}
            <Link href="/connect" className="font-medium text-primary hover:underline">Help</Link>
          </p>
        </CardContent>
      </Card>
    </form>
  );
}
