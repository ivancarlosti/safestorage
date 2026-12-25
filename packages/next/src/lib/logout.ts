'use server';

import { cookies } from 'next/headers';
import request from '@/lib/request';

export const logout = async () => {
	const cookieStore = await cookies();
	const token = cookieStore.get('token')?.value;

	if (token) {
		await request.post({
			url: 'auth/logout',
			headers: {
				authorization: `Bearer ${token}`
			}
		});
	}

	cookieStore.delete('token');
};
