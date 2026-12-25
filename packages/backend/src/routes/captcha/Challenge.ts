import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { SETTINGS } from '@/structures/settings.js';
import { createAltchaChallenge } from '@/utils/Altcha.js';

export const schema = {
	summary: 'ALTCHA challenge',
	description: 'Returns a fresh self-hosted ALTCHA proof-of-work challenge for the login and registration forms',
	tags: ['Server'],
	response: {
		200: z.any().describe('The ALTCHA challenge object.')
	}
};

export const options = {
	url: '/captcha/challenge',
	method: 'get'
};

export const run = async (_: unknown, res: FastifyReply) => {
	res.header('Cache-Control', 'no-store');
	if (!SETTINGS.altchaEnabled) {
		return res.send({ disabled: true });
	}
	return res.send(await createAltchaChallenge());
};
