'use client';

import React from 'react';
import Link from 'next/link';
import { useCurrentUser } from '@/features/auth/hooks/useCurrentUser';

export const ChatRoomListHeader: React.FC = () => {
  const { user } = useCurrentUser();

  return (
    <header className="sticky top-0 z-10 bg-background border-b">
      <div className="container max-w-4xl mx-auto flex items-center justify-between h-16 px-4">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold">D D¤</h1>
        </div>

        <div className="flex items-center gap-4">
          <span className="text-sm text-muted-foreground">
            {user?.nickname}Ø
          </span>
          <Link
            href="/my-page"
            className="text-sm font-medium text-primary hover:underline"
          >
            Èt˜tÀ
          </Link>
        </div>
      </div>
    </header>
  );
};
