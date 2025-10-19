'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { apiClient } from '@/lib/remote/api-client';
import type { LoginRequest, LoginResponse } from '@/features/auth/lib/dto';

export function useLogin() {
  const router = useRouter();

  return useMutation({
    mutationFn: async (data: LoginRequest) => {
      const response = await apiClient.post<LoginResponse>(
        '/api/auth/login',
        data,
      );
      return response.data;
    },
    onSuccess: (data) => {
      router.replace(data.redirectTo);
    },
    onError: (error) => {
      console.error('Login failed:', error);
    },
  });
}
