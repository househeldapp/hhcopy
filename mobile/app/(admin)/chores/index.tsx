import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  Alert,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Swipeable } from 'react-native-gesture-handler';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useChoreStore } from '../../../src/stores';
import { EffortDots } from '../../../src/components/chores';
import { EmptyState } from '../../../src/components/ui';
import { choreTemplates, type ChoreTemplate } from '../../../src/mocks/choreTemplates';
import type { Chore, ScheduleType } from '../../../src/types';
import type { Href } from 'expo-router';

// ---------------------------------------------------------------------------
// Filter tab type
// ---------------------------------------------------------------------------
type FilterTab = 'all' | 'active' | 'paused';
type TypeTab = 'all' | 'scheduled' | 'one_time';

// ---------------------------------------------------------------------------
// Schedule type badge configuration
// ---------------------------------------------------------------------------
const SCHEDULE_BADGE: Record<ScheduleType, { label: string; color: string }> = {
  recurring: { label: 'Recurring', color: Colors.primary },
  on_request: { label: 'On-Request', color: Colors.info },
};

// ---------------------------------------------------------------------------
// Category list for preset suggestions (ordering preserved)
// ---------------------------------------------------------------------------
const TEMPLATE_CATEGORIES = Object.keys(choreTemplates);

// ===========================================================================
// Component
// ===========================================================================
export default function ManageChoresScreen() {
  const router = useRouter();

  const chores = useChoreStore(s => s.chores);
  const load = useChoreStore(s => s.load);
  const deleteChore = useChoreStore(s => s.deleteChore);
  const updateChore = useChoreStore(s => s.updateChore);

  // ---- local state --------------------------------------------------------
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [typeTab, setTypeTab] = useState<TypeTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});

  // Ensure store has data
  useEffect(() => {
    if (chores.length === 0) {
      load();
    }
  }, [chores.length, load]);

  // ---- derived / filtered list --------------------------------------------
  const filteredChores = useMemo(() => {
    let list = chores;

    // Filter by active/paused
    if (filterTab === 'active') {
      list = list.filter(c => c.isActive);
    } else if (filterTab === 'paused') {
      list = list.filter(c => !c.isActive);
    }

    // Filter by schedule type
    if (typeTab === 'scheduled') {
      list = list.filter(c => c.scheduleType === 'recurring');
    } else if (typeTab === 'one_time') {
      list = list.filter(c => c.scheduleType === 'on_request');
    }

    // Filter by search
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(c => c.name.toLowerCase().includes(q));
    }

    return list;
  }, [chores, filterTab, typeTab, searchQuery]);

  // ---- handlers -----------------------------------------------------------
  const handleCreateChore = () => {
    router.push('/(admin)/chores/create' as Href);
  };

  const handleChorePress = (chore: Chore) => {
    router.push({
      pathname: '/(admin)/chores/detail/[id]',
      params: { id: chore.id },
    } as unknown as Href);
  };

  const handleEdit = (chore: Chore) => {
    router.push({
      pathname: '/(admin)/chores/detail/[id]',
      params: { id: chore.id },
    } as unknown as Href);
  };

  const handleTogglePause = (chore: Chore) => {
    updateChore(chore.id, { isActive: !chore.isActive });
  };

  const handleDelete = (chore: Chore) => {
    Alert.alert('Delete Chore', `Are you sure you want to delete "${chore.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteChore(chore.id) },
    ]);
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

  const toggleCategory = (cat: string) => {
    setExpandedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  // =========================================================================
  // Render helpers
  // =========================================================================

  const renderFilterTabs = () => {
    const tabs: { key: FilterTab; label: string }[] = [
      { key: 'all', label: 'All' },
      { key: 'active', label: 'Active' },
      { key: 'paused', label: 'Paused' },
    ];
    const typeTabs: { key: TypeTab; label: string }[] = [
      { key: 'all', label: 'All types' },
      { key: 'scheduled', label: 'Scheduled' },
      { key: 'one_time', label: 'One-Time' },
    ];

    return (
      <View>
        <View style={styles.filterRow}>
          {tabs.map(t => {
            const isActive = filterTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setFilterTab(t.key)}
                style={[styles.filterTab, isActive && styles.filterTabActive]}
              >
                <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.filterRow}>
          {typeTabs.map(t => {
            const isActive = typeTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setTypeTab(t.key)}
                style={[styles.filterTab, isActive && styles.filterTabActive]}
              >
                <Text style={[styles.filterTabText, isActive && styles.filterTabTextActive]}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderSearchBar = () => (
    <View style={styles.searchContainer}>
      <Ionicons name="search" size={18} color={Colors.textTertiary} />
      <RNTextInput
        style={styles.searchInput}
        placeholder="Search chores..."
        placeholderTextColor={Colors.textTertiary}
        value={searchQuery}
        onChangeText={setSearchQuery}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {searchQuery.length > 0 && (
        <Pressable onPress={() => setSearchQuery('')} hitSlop={8} style={styles.clearButton}>
          <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
        </Pressable>
      )}
    </View>
  );

  const renderScheduleBadge = (scheduleType: ScheduleType) => {
    const cfg = SCHEDULE_BADGE[scheduleType];
    return (
      <View style={[styles.scheduleBadge, { backgroundColor: `${cfg.color}20` }]}>
        <Text style={[styles.scheduleBadgeText, { color: cfg.color }]}>{cfg.label}</Text>
      </View>
    );
  };

  const renderSwipeActions = (chore: Chore) => {
    return (
      <View style={styles.swipeActionsContainer}>
        <Pressable
          onPress={() => handleEdit(chore)}
          style={[styles.swipeAction, { backgroundColor: Colors.primary }]}
        >
          <Ionicons name="create-outline" size={20} color={Colors.white} />
          <Text style={styles.swipeActionText}>Edit</Text>
        </Pressable>
        <Pressable
          onPress={() => handleTogglePause(chore)}
          style={[styles.swipeAction, { backgroundColor: Colors.warning }]}
        >
          <Ionicons
            name={chore.isActive ? 'pause-circle-outline' : 'play-circle-outline'}
            size={20}
            color={Colors.white}
          />
          <Text style={styles.swipeActionText}>{chore.isActive ? 'Pause' : 'Resume'}</Text>
        </Pressable>
        <Pressable
          onPress={() => handleDelete(chore)}
          style={[styles.swipeAction, { backgroundColor: Colors.error }]}
        >
          <Ionicons name="trash-outline" size={20} color={Colors.white} />
          <Text style={styles.swipeActionText}>Delete</Text>
        </Pressable>
      </View>
    );
  };

  const renderChoreItem = (chore: Chore) => {
    const assigneeCount = chore.assignments.length;

    return (
      <Swipeable
        key={chore.id}
        renderRightActions={() => renderSwipeActions(chore)}
        overshootRight={false}
        rightThreshold={40}
      >
        <Pressable
          onPress={() => handleChorePress(chore)}
          style={({ pressed }) => [styles.choreCard, pressed && styles.choreCardPressed]}
        >
          <View style={styles.choreTopRow}>
            <Text style={styles.choreName} numberOfLines={1}>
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
            {renderScheduleBadge(chore.scheduleType)}
            <EffortDots level={chore.effortLevel} />
            <View style={styles.roomTag}>
              <Text style={styles.roomTagText}>{chore.room}</Text>
            </View>
            <Text style={styles.assigneeText}>
              {assigneeCount} {assigneeCount === 1 ? 'assignee' : 'assignees'}
            </Text>
          </View>
        </Pressable>
      </Swipeable>
    );
  };

  const renderPresetSuggestions = () => (
    <View style={styles.suggestionsContainer}>
      <Pressable
        onPress={() => setSuggestionsExpanded(prev => !prev)}
        style={styles.suggestionsHeader}
      >
        <Text style={styles.suggestionsTitle}>Quick Add from Suggestions</Text>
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
                <Pressable onPress={() => toggleCategory(cat)} style={styles.categoryHeader}>
                  <Ionicons
                    name={isOpen ? 'chevron-down' : 'chevron-forward'}
                    size={16}
                    color={Colors.textSecondary}
                  />
                  <Text style={styles.categoryName}>{cat}</Text>
                  <Text style={styles.categoryCount}>({templates.length})</Text>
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
                    >
                      <View style={styles.templateLeft}>
                        <Ionicons name="add-circle-outline" size={18} color={Colors.primary} />
                        <Text style={styles.templateName}>{tmpl.name}</Text>
                      </View>
                      <View style={styles.templateRight}>
                        <EffortDots level={tmpl.suggestedEffort} size={6} />
                        <Text style={styles.templatePoints}>{tmpl.suggestedPoints} pts</Text>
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

  // =========================================================================
  // Main render
  // =========================================================================
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Manage Chores</Text>
        <Pressable onPress={handleCreateChore} style={styles.addButton} hitSlop={8}>
          <Ionicons name="add" size={28} color={Colors.primary} />
        </Pressable>
      </View>

      {/* Filter tabs */}
      {renderFilterTabs()}

      {/* Search bar */}
      {renderSearchBar()}

      {/* Content */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {filteredChores.length === 0 ? (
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
        ) : (
          <View style={styles.choreList}>{filteredChores.map(renderChoreItem)}</View>
        )}

        {/* Preset suggestions */}
        {renderPresetSuggestions()}
      </ScrollView>
    </SafeAreaView>
  );
}

// ===========================================================================
// Styles
// ===========================================================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // -- Header ---------------------------------------------------------------
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  addButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Filter tabs ----------------------------------------------------------
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  filterTab: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterTabActive: {
    backgroundColor: Colors.primary,
  },
  filterTabText: {
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  filterTabTextActive: {
    color: Colors.white,
  },

  // -- Search ---------------------------------------------------------------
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
    height: 44,
  },
  searchInput: {
    flex: 1,
    ...Typography.body,
    color: Colors.textPrimary,
    marginLeft: Spacing.xs,
    height: '100%',
    paddingVertical: 0,
  },
  clearButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // -- Scroll / list --------------------------------------------------------
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  choreList: {
    gap: Spacing.sm,
  },

  // -- Chore card -----------------------------------------------------------
  choreCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    ...Shadows.md,
  } as ViewStyle,
  choreCardPressed: {
    opacity: 0.85,
  },
  choreTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  choreName: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.xs,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },

  // -- Meta row -------------------------------------------------------------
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
  scheduleBadgeText: {
    ...Typography.caption,
  },
  roomTag: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roomTagText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  assigneeText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },

  // -- Swipe actions --------------------------------------------------------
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
  swipeActionText: {
    ...Typography.caption,
    color: Colors.white,
  },

  // -- Suggestions ----------------------------------------------------------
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
  suggestionsTitle: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  categoriesList: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  categoryBlock: {
    marginBottom: Spacing.xs,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    minHeight: 44,
    gap: Spacing.xs,
  },
  categoryName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  categoryCount: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },

  // -- Template items -------------------------------------------------------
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
  templateName: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  templateRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  templatePoints: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
});
