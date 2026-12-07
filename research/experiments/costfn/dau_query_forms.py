"""Compile the exact captured DAU query forms with typed literal slots."""
from dataclasses import dataclass
import re


TARGET = 'e9690ee0-039d-4cd0-af09-fc3d495066ef'
MEMBER = '__dau_form_member_329498__'
SERVICES = ('posts', 'profile', 'comments', 'reactions')
GROUPS = {svc: '__dau_form_groups_' + svc + '_329498__' for svc in SERVICES}
UUID = r"'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'"
LIST = re.compile(UUID + '(?:, ' + UUID + '){0,63}')
SIMPLE = re.compile(r'[A-Za-z0-9_./:\-]{1,512}')
SLOTS = re.compile('|'.join(re.escape("'" + name + "'") for name in (TARGET, MEMBER, *GROUPS.values())))


@dataclass(frozen=True)
class Form:
    name: str
    source: str
    marker: str | None = None
    binder: bool = False

    def match(self, sql, inside):
        if inside != self.binder:
            return None
        if self.marker is None:
            return () if self.source == sql else None
        before, after = self.source.split(self.marker)
        if not sql.startswith(before) or not sql.endswith(after) or len(sql) <= len(before) + len(after):
            return None
        values = sql[len(before):len(sql) - len(after)]
        if LIST.fullmatch(values) is None:
            return None
        return tuple(token[1:-1] for token in values.split(', '))

    def sample(self):
        return self.source if self.marker is None else self.source.replace(self.marker, "'" + TARGET + "'")


def registry():
    import arm_f
    import core_feed
    from dau_sustain_reference import ordered_capture
    from engagement_queries import capture

    wire = core_feed.wire()
    wire['requests'][0]['payload']['sql'] = arm_f.document_contract(wire['requests'][0]['payload']['sql'])
    wire = ordered_capture(capture(wire, True))
    forms = [Form(name, item['payload']['sql'], None if name == 'feed' else '__POST_IDS__')
        for name, item in zip(('feed', 'reactions', 'comments'), wire['requests'][:3], strict=True)]
    forms.extend(Form('prepare-' + service, 'SELECT DISTINCT doc_id, author_key, posted_by, body, ad_mode, ad_target '
        f'FROM "{service}" WHERE doc_id IN (__DAU_IDS__)', '__DAU_IDS__', True) for service in SERVICES)
    return tuple(forms)


def binding(form, ids, readable, member, allowed, group_meta, hints):
    if (group_meta is not None or allowed is None or not SIMPLE.fullmatch(member)
            or set(readable) - set(SERVICES) or set(allowed) - set(SERVICES)
            or any(not SIMPLE.fullmatch(group) for groups in readable.values() for group in groups)):
        return None
    if form.binder:
        service = form.name.removeprefix('prepare-')
        if set(readable) != {service} or set(allowed) != {service} or not ids:
            return None
        if hints and (set(hints) != {service} or tuple(hints[service]) != tuple(sorted(set(ids)))):
            return None
    elif hints:
        return None
    if member == MEMBER or any(group in GROUPS.values() or group in (MEMBER, TARGET)
            for groups in readable.values() for group in groups) or TARGET in ids:
        return None
    return {"'" + MEMBER + "'": "'" + member + "'", "'" + TARGET + "'": ', '.join("'" + v + "'" for v in ids),
        **{"'" + GROUPS[svc] + "'": ', '.join("'" + v + "'" for v in groups)
            for svc, groups in readable.items() if groups}}


def form_compiler(original, cache, version, count, inside, forms=None):
    forms = registry() if forms is None else forms

    def compile(user_sql, readable_groups_by_service, member_key='anon', allowed_services=None, max_limit=None,
                group_meta=None, document_ids_by_service=None):
        active = version(member_key)
        readable, hints = readable_groups_by_service, document_ids_by_service
        if active is not None:
            for form in forms:
                ids = form.match(user_sql, inside())
                if ids is None:
                    continue
                literals = binding(form, ids, readable, member_key, allowed_services, group_meta, hints)
                if literals is None:
                    break
                epoch, fingerprint, _ = active
                shape = (form.name, form.source, sorted(allowed_services), max_limit,
                    sorted((svc, bool(groups)) for svc, groups in readable.items()), sorted(hints or ()))
                groups = {svc: [GROUPS[svc]] if actual else [] for svc, actual in readable.items()}
                template = cache.obtain('form:' + form.name, epoch, fingerprint, shape,
                    lambda: original(form.sample(), groups, MEMBER, allowed_services, max_limit, None,
                        {svc: [TARGET] for svc in hints} if hints else None), count)
                return SLOTS.sub(lambda match: literals[match[0]], template)
            count('form:fallback', 'uncached')
        return original(user_sql, readable, member_key, allowed_services, max_limit, group_meta, document_ids_by_service)

    return compile
