import { SegmentedControl } from '@expo/ui/community/segmented-control';
import { useSQLiteContext } from 'expo-sqlite';
import { ScrollView, Text, View } from 'react-native';

import { setCategoryBucket } from '@/db/plan-repo';
import { listCategories } from '@/db/repo';
import { notifyDataChanged, useQuery } from '@/db/store';
import { BUCKET_COLOR, usePalette } from '@/lib/palette';

const OPTIONS = ['needs', 'wants'] as const;

export default function CategoriesScreen() {
  const db = useSQLiteContext();
  const colors = usePalette();
  const { data } = useQuery('categories:expense', (d) => listCategories(d, 'expense'));

  return (
    <ScrollView
      className="flex-1 bg-canvas dark:bg-neutral-950"
      contentContainerClassName="gap-3 p-5 pb-16">
      <Text className="text-base text-muted">
        Needs are essentials you can’t skip (rent, groceries, bills). Wants are everything else.
        This decides which budget each spend counts against.
      </Text>
      <View className="overflow-hidden rounded-2xl bg-white card-shadow dark:bg-neutral-900">
        {data?.map((c, i) => {
          const bucket = c.bucket === 'needs' ? 'needs' : 'wants';
          return (
            <View
              key={c.id}
              className={`flex-row items-center gap-3 px-4 py-3 ${
                i > 0 ? 'border-t border-neutral-100 dark:border-neutral-800' : ''
              }`}>
              <View className="h-3 w-3 rounded-full" style={{ backgroundColor: BUCKET_COLOR[bucket] }} />
              <Text className="flex-1 text-base text-ink dark:text-neutral-50">{c.name}</Text>
              <View style={{ width: 170 }}>
                <SegmentedControl
                  values={['Needs', 'Wants']}
                  selectedIndex={OPTIONS.indexOf(bucket)}
                  tintColor={colors.brand}
                  onChange={async (e) => {
                    await setCategoryBucket(db, c.id, OPTIONS[e.nativeEvent.selectedSegmentIndex]);
                    notifyDataChanged();
                  }}
                />
              </View>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}
