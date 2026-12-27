import type { Metadata } from 'next';
import { DashboardHeader } from '@/components/DashboardHeader';
import { DuplicatesManager } from '@/components/DuplicatesManager';

export const metadata: Metadata = {
	title: 'Dashboard - Duplicates'
};

export default function DashboardDuplicatesPage() {
	return (
		<>
			<DashboardHeader
				title="Duplicates"
				subtitle="Files with the same hash and size"
				breadcrumbs={[{ name: 'Duplicates', url: '/dashboard/duplicates' }]}
			/>
			<DuplicatesManager />
		</>
	);
}
