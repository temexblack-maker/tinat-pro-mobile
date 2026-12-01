import { ArrowLeft, BookmarkCheck, BookmarkPlus, Search } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PracticeTab } from '@/components/learn/PracticeTab';
import { GRADES, SUBJECTS } from '@/constants/curriculum';
import {
  listMaterials,
  type LocalMaterial,
  toggleMaterialDownloaded,
} from '@/lib/student-repo';
import { useApp } from '@/providers/AppProvider';

type LearnSegment = 'subjects' | 'practice' | 'offline';

export default function LearnScreen() {
  const { dataVersion } = useApp();
  const [segment, setSegment] = useState<LearnSegment>('subjects');
  const [selectedGrade, setSelectedGrade] = useState<string>('all');
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [materials, setMaterials] = useState<LocalMaterial[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadMaterials = useCallback(async () => {
    const rows = await listMaterials({
      subject: selectedSubject,
      grade: selectedGrade,
      onlyDownloaded: segment === 'offline',
    });
    setMaterials(rows);
  }, [selectedSubject, selectedGrade, segment]);

  useEffect(() => {
    void loadMaterials();
  }, [loadMaterials, dataVersion]);

  const filteredSubjects = SUBJECTS.filter(
    (s) =>
      s.name.toLowerCase().includes(query.trim().toLowerCase()) ||
      s.amharic.includes(query.trim())
  );

  async function handleToggleOffline(item: LocalMaterial) {
    await toggleMaterialDownloaded(item.id, !item.is_downloaded);
    await loadMaterials();
  }

  return (
    <ScrollView
      className="flex-1 bg-[#F7F8FC]"
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <Text className="text-2xl font-bold text-[#0F1E36]">Subjects & Practice</Text>
      <Text className="mt-1 text-sm text-slate-500">
        Grades 9–12 foundations, quizzes & your offline Pocket Library.
      </Text>

      <View className="mt-4 flex-row rounded-xl bg-slate-200 p-1">
        {(
          [
            ['subjects', 'Subjects'],
            ['practice', 'Quizzes'],
            ['offline', 'Pocket Library'],
          ] as [LearnSegment, string][]
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setSegment(key)}
            className={`flex-1 items-center rounded-lg py-2.5 ${segment === key ? 'bg-white' : ''}`}>
            <Text className="text-xs font-semibold text-[#0F1E36]">{label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-3">
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => setSelectedGrade('all')}
            className={`rounded-full px-3.5 py-2 ${selectedGrade === 'all' ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
            <Text
              className={`text-xs font-semibold ${selectedGrade === 'all' ? 'text-white' : 'text-slate-700'}`}>
              All Grades
            </Text>
          </Pressable>
          {GRADES.map((g) => (
            <Pressable
              key={g.id}
              onPress={() => setSelectedGrade(g.id)}
              className={`rounded-full px-3.5 py-2 ${selectedGrade === g.id ? 'bg-[#0F1E36]' : 'border border-slate-200 bg-white'}`}>
              <Text
                className={`text-xs font-semibold ${selectedGrade === g.id ? 'text-white' : 'text-slate-700'}`}>
                {g.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {segment === 'practice' ? (
        <View className="mt-4 gap-3">
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              <Pressable
                onPress={() => setSelectedSubject('all')}
                className={`rounded-full px-3 py-1.5 ${selectedSubject === 'all' ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'}`}>
                <Text
                  className={`text-xs font-semibold ${selectedSubject === 'all' ? 'text-white' : 'text-slate-700'}`}>
                  All Subjects
                </Text>
              </Pressable>
              {SUBJECTS.map((s) => (
                <Pressable
                  key={s.id}
                  onPress={() => setSelectedSubject(s.id)}
                  className={`rounded-full px-3 py-1.5 ${selectedSubject === s.id ? 'bg-[#2563EB]' : 'border border-slate-200 bg-white'}`}>
                  <Text
                    className={`text-xs font-semibold ${selectedSubject === s.id ? 'text-white' : 'text-slate-700'}`}>
                    {s.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <PracticeTab subject={selectedSubject} grade={selectedGrade} />
        </View>
      ) : segment === 'offline' ? (
        <View className="mt-4 gap-3">
          {materials.length > 0 ? (
            materials.map((item) => (
              <View
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-4">
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                      {item.subject} · Grade {item.grade}
                    </Text>
                    <Text className="mt-0.5 text-base font-bold text-[#0F1E36]">{item.title}</Text>
                  </View>
                  <Pressable onPress={() => void handleToggleOffline(item)} className="p-1.5">
                    <BookmarkCheck size={20} color="#16A34A" />
                  </Pressable>
                </View>
                <Text className="mt-2 text-xs leading-5 text-slate-700">{item.body}</Text>
              </View>
            ))
          ) : (
            <View className="rounded-2xl border border-slate-200 bg-white p-5">
              <Text className="text-sm font-bold text-[#0F1E36]">Your pocket library is empty</Text>
              <Text className="mt-1 text-xs text-slate-500">
                Open any subject lesson and tap &quot;Save offline&quot; to keep it ready without internet.
              </Text>
            </View>
          )}
        </View>
      ) : selectedSubject !== 'all' ? (
        <View className="mt-4 gap-3">
          <Pressable
            onPress={() => setSelectedSubject('all')}
            className="flex-row items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3 py-2">
            <ArrowLeft size={16} color="#0F1E36" />
            <Text className="text-xs font-semibold text-[#0F1E36]">All 9 Subjects</Text>
          </Pressable>

          {materials.length > 0 ? (
            materials.map((item) => {
              const isOpen = expandedId === item.id;
              return (
                <View
                  key={item.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4">
                  <Pressable onPress={() => setExpandedId(isOpen ? null : item.id)}>
                    <Text className="text-[11px] font-bold uppercase text-[#2563EB]">
                      Grade {item.grade} · {item.topic}
                    </Text>
                    <Text className="mt-1 text-base font-bold text-[#0F1E36]">{item.title}</Text>
                    <Text
                      numberOfLines={isOpen ? undefined : 3}
                      className="mt-2 text-xs leading-5 text-slate-600">
                      {item.body}
                    </Text>
                  </Pressable>

                  <View className="mt-3 flex-row items-center justify-between border-t border-slate-100 pt-3">
                    <Pressable
                      onPress={() => void handleToggleOffline(item)}
                      className="flex-row items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5">
                      {item.is_downloaded ? (
                        <>
                          <BookmarkCheck size={15} color="#16A34A" />
                          <Text className="text-xs font-semibold text-green-700">Saved offline</Text>
                        </>
                      ) : (
                        <>
                          <BookmarkPlus size={15} color="#0F1E36" />
                          <Text className="text-xs font-semibold text-[#0F1E36]">Save offline</Text>
                        </>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => setSegment('practice')}
                      className="rounded-lg bg-blue-50 px-3 py-1.5">
                      <Text className="text-xs font-semibold text-[#2563EB]">Practice quiz →</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          ) : (
            <View className="rounded-2xl border border-slate-200 bg-white p-5">
              <Text className="text-sm text-slate-500">
                No lessons cached for this subject/grade filter yet.
              </Text>
            </View>
          )}
        </View>
      ) : (
        <View className="mt-4 gap-3">
          <View className="flex-row items-center rounded-xl border border-slate-200 bg-white px-3">
            <Search size={18} color="#64748B" />
            <TextInput
              className="ml-2 min-h-[44px] flex-1 text-sm text-slate-900"
              placeholder="Search subject..."
              placeholderTextColor="#94A3B8"
              value={query}
              onChangeText={setQuery}
            />
          </View>

          {filteredSubjects.map((subject) => (
            <Pressable
              key={subject.id}
              onPress={() => setSelectedSubject(subject.id)}
              className="rounded-2xl border border-slate-200 bg-white p-4 active:bg-slate-50">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-3">
                  <View
                    style={{ backgroundColor: subject.badgeBg }}
                    className="h-10 w-10 items-center justify-center rounded-xl">
                    <Text style={{ color: subject.accent }} className="text-base font-bold">
                      {subject.name.slice(0, 2).toUpperCase()}
                    </Text>
                  </View>
                  <View>
                    <Text className="text-base font-bold text-[#0F1E36]">{subject.name}</Text>
                    <Text className="text-xs text-slate-500">{subject.amharic}</Text>
                  </View>
                </View>
                <Text className="text-xs font-semibold text-[#2563EB]">Explore →</Text>
              </View>
              <Text className="mt-2 text-xs text-slate-600">{subject.description}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
