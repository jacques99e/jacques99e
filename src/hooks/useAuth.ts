"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { localAuth } from "@/lib/db";
import type { User } from "@supabase/supabase-js";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const cached = localAuth.getUser();
    if (cached) {
      setUser({ id: cached.id, phone: cached.phone } as User);
      setLoading(false);
    }

    const init = async () => {
      if (!navigator.onLine && cached) {
        setLoading(false);
        return;
      }

      try {
        const { data } = await Promise.race([
          supabase.auth.getSession(),
          new Promise<never>((_, reject) =>
            window.setTimeout(() => reject(new Error("auth-timeout")), 4000)
          ),
        ]);
        const session = data.session;
        if (session?.user) {
          setUser(session.user);
          localAuth.saveSession(session.access_token, {
            id: session.user.id,
            phone: session.user.phone,
          });
        } else {
          setUser(null);
          localAuth.clear();
        }
      } catch {
        if (!cached) setUser(null);
      } finally {
        setLoading(false);
      }
    };

    void init();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (session?.user) {
          setUser(session.user);
          localAuth.saveSession(session.access_token, {
            id: session.user.id,
            phone: session.user.phone,
          });
          return;
        }
        if (event === "SIGNED_OUT") {
          setUser(null);
          localAuth.clear();
        }
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    localAuth.clear();
    setUser(null);
  }, []);

  return { user, loading, signOut, supabase };
}
