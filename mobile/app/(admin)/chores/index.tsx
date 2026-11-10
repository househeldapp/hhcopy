import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, FlatList, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
// Smoke nav Item B: RNGH's supported swipeable on the new architecture —
// the legacy `Swipeable` (deprecated) + RN Pressable combination is a
// documented onPress double-fire vector under Fabric. Reanimated is already
// in the binary, so this stays OTA-safe. Same props, same actions.
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useChoreStore } from '../../../src/stores';
import { EffortDots, ChoreStatusText } from '../../../src/components/chores';
import {
  ConfirmDialog,
  EmptyState,
  SearchBar,
  ScreenHero,
  SegmentedToggle,
  Text,
} from '../../../src/components/ui';
import { choreTemplates, type ChoreTemplate } from '../../../src/mocks/choreTemplates';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import type { Chore, ScheduleType } from '../../../src/types';
import type { Href } from 'expo-router';

type FilterTab = 'all' | 'active' | 'paused';
type TypeTab = 'all' | 'scheduled' | 'on_request';

const SCHEDULE_BADGE: Record<ScheduleType, { label: string; color: string }> = {
  recurring: { label: 'Recurring', color: Colors.primary },
  on_request: { label: 'On-Request', color: Colors.info },
};

const TEMPLATE_CATEGORIES = Object.keys(choreTemplates);

// Perf #7 (surgical): the swipeable chore card, extracted ONLY so it can be
// React.memo'd behind the FlatList — with the old ScrollView + .map() +
// inline render fn, every search keystroke re-rendered every card. All
// handlers arrive as stable callbacks; a card re-renders only when its own
// chore object changes. Broader componentization of this list is the
// deferred post-launch pass.
interface AdminChoreRowProps {
  chore: Chore;
  onPress: (chore: Chore) => void;
  onEdit: (chore: Chore) => void;
  onTogglePause: (chore: Chore) => void;
  onDelete: (chore: Chore) => void;
}

const AdminChoreRow = React.memo(function AdminChoreRow({
  chore,
  onPress,
  onEdit,
  onTogglePause,
  onDelete,
}: AdminChoreRowProps) {
  const assigneeCount = chore.assignments.length;
  const scheduleCfg = SCHEDULE_BADGE[chore.scheduleType];

  const renderSwipeActions = () => (
    <View style={styles.swipeActionsContainer}>
      <Pressable
        onPress={() => onEdit(chore)}
        style={[styles.swipeAction, { backgroundColor: Colors.primary }]}
        accessibilityRole="button"
        accessibilityLabel="Edit chore"
      >
        <Ionicons name="create-outline" size={20} color={Colors.white} />
        <Text variant="caption" color={Colors.white}>
          Edit
        </Text>
      </Pressable>
      <Pressable
        onPress={() => onTogglePause(chore)}
        style={[styles.swipeAction, { backgroundColor: Colors.warning }]}
        accessibilityRole="button"
        accessibilityLabel={chore.isActive ? 'Pause chore' : 'Resume chore'}
      >
        <Ionicons
          name={chore.isActive ? 'pause-circle-outline' : 'play-circle-outline'}
          size={20}
          color={Colors.white}
        />
        <Text variant="caption" color={Colors.white}>
          {chore.isActive ? 'Pause' : 'Resume'}
        </Text>
      </Pressable>
      <Pressable
        onPress={() => onDelete(chore)}
        style={[styles.swipeAction, { backgroundColor: Colors.error }]}
        accessibilityRole="button"
        accessibilityLabel="Delete chore"
      >
        <Ionicons name="trash-outline" size={20} color={Colors.white} />
        <Text variant="caption" color={Colors.white}>
          Delete
        </Text>
      </Pressable>
    </View>
  );

  return (
    <ReanimatedSwipeable
      renderRightActions={renderSwipeActions}
      overshootRight={false}
      rightThreshold={40}
    >
      <Pressable
        onPress={() => onPress(chore)}
        style={({ pressed }) => [styles.choreCard, pressed && styles.choreCardPressed]}
        accessibilityRole="button"
      >
        <View style={styles.choreTopRow}>
          <Text variant="bodyLarge" weight="semiBold" numberOfLines={1} style={styles.choreName}>
            {chore.name}
          </Text>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: chore.isActive ? Colors.success : Colors.textTertiary },
            ]}
          />
        </View>
        <View style={styles.choreMetaRow}>
          <View style={[styles.scheduleBadge, { backgroundColor: `${scheduleCfg.color}20` }]}>
            <Text variant="caption" color={scheduleCfg.color}>
              {scheduleCfg.label}
            </Text>
          </View>
          <EffortDots level={chore.effortLevel} />
          <View style={styles.roomTag}>
            <Text variant="caption" color={Colors.textSecondary}>
              {chore.room}
            </Text>
          </View>
          {/* Bryson #1 3-state status. statusSummary is null for
              on_request chores — fall back to the legacy assignee count
              row in that case since on-request chores get assigned
              per-instance, not at the chore level. */}
          {chore.statusSummary ? (
            <ChoreStatusText statusSummary={chore.statusSummary} />
          ) : (
            <Text variant="caption" color={Colors.textTertiary}>
              {assigneeCount} {assigneeCount === 1 ? 'assignee' : 'assignees'}
            </Text>
          )}
        </View>
      </Pressable>
    </ReanimatedSwipeable>
  );
});

// Replaces the old choreList `gap` — FlatList spaces rows via a separator.
const ChoreListSeparator = () => <View style={styles.itemSeparator} />;

export default function ManageChoresScreen() {
  const router = useRouter();
  const chores = useChoreStore(s => s.chores);
  const load = useChoreStore(s => s.load);
  const deleteChore = useChoreStore(s => s.deleteChore);
  const updateChore = useChoreStore(s => s.updateChore);

  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [typeTab, setTypeTab] = useState<TypeTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [pendingDelete, setPendingDelete] = useState<Chore | null>(null);

  useEffect(() => {
    if (chores.length === 0) load();
  }, [chores.length, load]);

  const filteredChores = useMemo(() => {
    let list = chores;
    if (filterTab === 'active') list = list.filter(c => c.isActive);
    else if (filterTab === 'paused') list = list.filter(c => !c.isActive);
    if (typeTab === 'scheduled') list = list.filter(c => c.scheduleType === 'recurring');
    else if (typeTab === 'on_request') list = list.filter(c => c.scheduleType === 'on_request');
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(c => c.name.toLowerCase().includes(q));
    }
    return list;
  }, [chores, filterTab, typeTab, searchQuery]);

  const handleCreateChore = () => router.push('/(admin)/chores/create' as Href);
  // Route to edit/[id] (the canonical edit surface that mirrors create's
  // section structure). detail/[id] is the legacy AccordionSection-style
  // screen, still registered in (admin)/_layout.tsx for any deep-links
  // that may target it but no longer reached from the admin chore list.
  // Tracked for removal in a follow-up cleanup PR.
  //
  // Perf #7: the row handlers are useCallback-stable so AdminChoreRow's
  // React.memo actually holds across re-renders (search keystrokes,
  // filter-tab flips).
  const handleChorePress = useCallback(
    (chore: Chore) =>
      router.push({
        pathname: '/(admin)/chores/edit/[id]',
        params: { id: chore.id },
      } as unknown as Href),
    [router]
  );
  // Sweep S-33: a failed pause used to be an unhandled rejection — nothing
  // on screen, and the chore just stayed as it was.
  const handleTogglePause = useCallback(
    (chore: Chore) =>
      updateChore(chore.id, { isActive: !chore.isActive }).catch(err =>
        apiErrorAlert(err, chore.isActive ? 'Could not pause chore' : 'Could not resume chore')
      ),
    [updateChore]
  );

  const handleDelete = useCallback((chore: Chore) => setPendingDelete(chore), []);

  const handleDeleteConfirm = () => {
    if (pendingDelete) deleteChore(pendingDelete.id);
    setPendingDelete(null);
  };

  const handleTemplatePress = (template: ChoreTemplate) => {
    router.push({
      pathname: '/(admin)/chores/create',
      params: {
        name: template.name,
        effort: String(template.suggestedEffort),
        points: String(template.suggestedPoints),
        room: template.room,
        category: template.category,
      },
    } as unknown as Href);
  };

  const toggleCategory = (cat: string) =>
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));

  const renderFilterTabs = () => {
    const tabs: { value: FilterTab; label: string }[] = [
      { value: 'all', label: 'All' },
      { value: 'active', label: 'Active' },
      { value: 'paused', label: 'Paused' },
    ];
    const typeTabs: { value: TypeTab; label: string }[] = [
      { value: 'all', label: 'All types' },
      { value: 'scheduled', label: 'Scheduled' },
      { value: 'on_request', label: 'On-Request' },
    ];
    return (
      <View style={styles.filterStack}>
        <SegmentedToggle options={tabs} value={filterTab} onChange={setFilterTab} size="sm" />
        <SegmentedToggle options={typeTabs} value={typeTab} onChange={setTypeTab} size="sm" />
      </View>
    );
  };

  const renderSearchBar = () => (
    <SearchBar
      value={searchQuery}
      onChangeText={setSearchQuery}
      placeholder="Search chores..."
      containerStyle={styles.searchContainer}
      inputStyle={styles.searchInput}
      clearButtonStyle={styles.clearButton}
      autoCapitalize="none"
      autoCorrect={false}
    />
  );

  const renderChoreItem = useCallback(
    ({ item }: { item: Chore }) => (
      <AdminChoreRow
        chore={item}
        onPress={handleChorePress}
        onEdit={handleChorePress}
        onTogglePause={handleTogglePause}
        onDelete={handleDelete}
      />
    ),
    [handleChorePress, handleTogglePause, handleDelete]
  );

  const keyExtractor = useCallback((chore: Chore) => chore.id, []);

  const renderPresetSuggestions = () => (
    <View style={styles.suggestionsContainer}>
      <Pressable
        onPress={() => setSuggestionsExpanded(prev => !prev)}
        style={styles.suggestionsHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded: suggestionsExpanded }}
      >
        <Text variant="h4">Quick Add from Suggestions</Text>
        <Ionicons
          name={suggestionsExpanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={Colors.textSecondary}
        />
      </Pressable>
      {suggestionsExpanded && (
        <View style={styles.categoriesList}>
          {TEMPLATE_CATEGORIES.map(cat => {
            const isOpen = expandedCategories[cat] ?? false;
            const templates = choreTemplates[cat];
            return (
              <View key={cat} style={styles.categoryBlock}>
                <Pressable
                  onPress={() => toggleCategory(cat)}
                  style={styles.categoryHeader}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                >
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={Colors.textSecondary}
                  />
                  <Text variant="body" weight="semiBold">
                    {cat}
                  </Text>
                  <Text variant="caption" color={Colors.textTertiary}>
                    ({templates.length})
                  </Text>
                </Pressable>
                {isOpen &&
                  templates.map(tmpl => (
                    <Pressable
                      key={tmpl.name}
                      onPress={() => handleTemplatePress(tmpl)}
                      style={({ pressed }) => [
                        styles.templateItem,
                        pressed && styles.templateItemPressed,
                      ]}
                      accessibilityRole="button"
                    >
                      <View style={styles.templateLeft}>
                        <Ionicons name="add-circle-outline" size={18} color={Colors.primary} />
                        <Text variant="body" style={styles.templateName}>
                          {tmpl.name}
                        </Text>
                      </View>
                      <View style={styles.templateRight}>
                        <EffortDots level={tmpl.suggestedEffort} size={6} />
                        <Text variant="caption" color={Colors.textSecondary}>
                          {tmpl.suggestedPoints} pts
                        </Text>
                      </View>
                    </Pressable>
                  ))}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Manage Chores"
        onBack={() => router.back()}
        trailing={
          <>
            <Pressable
              onPress={handleCreateChore}
              style={styles.trailingButton}
              hitSlop={8}
              accessibilityLabel="Create chore"
              accessibilityRole="button"
            >
              <Ionicons name="add" size={28} color={Colors.primary} />
            </Pressable>
          </>
        }
      />
      {renderFilterTabs()}
      {renderSearchBar()}
      {/* Perf #7: FlatList + memo'd rows replaces ScrollView + .map(). The
          suggestions block scrolls with the list as its footer (same order
          as before, including above the empty state's footer position). */}
      <FlatList
        data={filteredChores}
        keyExtractor={keyExtractor}
        renderItem={renderChoreItem}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ItemSeparatorComponent={ChoreListSeparator}
        ListEmptyComponent={
          <EmptyState
            icon="clipboard-outline"
            title="No chores found"
            message={
              searchQuery.trim()
                ? 'No chores match your search. Try a different query.'
                : filterTab === 'paused'
                  ? 'No paused chores. All chores are active!'
                  : 'No chores yet. Create your first chore to get started.'
            }
            actionLabel={!searchQuery.trim() && filterTab === 'all' ? 'Create Chore' : undefined}
            onAction={!searchQuery.trim() && filterTab === 'all' ? handleCreateChore : undefined}
          />
        }
        ListFooterComponent={renderPresetSuggestions()}
      />
      <ConfirmDialog
        visible={pendingDelete !== null}
        title="Delete Chore"
        message={pendingDelete ? `Are you sure you want to delete "${pendingDelete.name}"?` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={handleDeleteConfirm}
        onCancel={() => setPendingDelete(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  trailingButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterStack: {
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    // minHeight: grows with large text instead of clipping the placeholder.
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    // RN TextInput literal — matches the body text style (14/20)
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textPrimary,
    marginLeft: Spacing.xs,
    alignSelf: 'stretch',
    paddingVertical: 0,
  },
  clearButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollView: { flex: 1 },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  // Perf #7: replaces the old choreList { gap } — FlatList rows are spaced
  // by ItemSeparatorComponent instead of a flex-gap wrapper.
  itemSeparator: { height: Spacing.sm },
  choreCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    ...Shadows.md,
  } as ViewStyle,
  choreCardPressed: { opacity: 0.85 },
  choreTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  choreName: { flex: 1, marginRight: Spacing.xs },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: BorderRadius.circle,
  },
  choreMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  scheduleBadge: {
    borderRadius: BorderRadius.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roomTag: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  swipeActionsContainer: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  swipeAction: {
    width: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  suggestionsContainer: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    ...Shadows.sm,
  } as ViewStyle,
  suggestionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    minHeight: 48,
  },
  categoriesList: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  categoryBlock: { marginBottom: Spacing.xs },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  // A long template name wraps instead of pushing "N pts" off the right edge.
  templateName: {
    flexShrink: 1,
  },
  templateItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.xs,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.xs,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  templateItemPressed: {
    backgroundColor: Colors.surfaceSecondary,
  },
  templateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
  },
  templateRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
