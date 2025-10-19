import { z } from 'zod';

export const CreateChatRoomRequestSchema = z.object({
  name: z
    .string()
    .min(1, '채팅방 이름을 입력해주세요')
    .max(50, '채팅방 이름은 최대 50자입니다'),
});

export const CreateChatRoomResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.string(),
    name: z.string(),
    created_at: z.string(),
  }),
  redirectTo: z.string(),
});

export type CreateChatRoomRequest = z.infer<
  typeof CreateChatRoomRequestSchema
>;
export type CreateChatRoomResponse = z.infer<
  typeof CreateChatRoomResponseSchema
>;
