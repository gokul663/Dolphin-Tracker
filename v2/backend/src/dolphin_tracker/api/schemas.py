"""HTTP request/response models that are not domain records. Domain records live in domain/models.py."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import ConfigDict, Field

from dolphin_tracker.domain.base import ApiModel
from dolphin_tracker.domain.lists import Category
from dolphin_tracker.domain.models import (
    FieldDef,
    HardwareCosts,
    Project,
    ProjectType,
    ScreenInput,
    ScreenStatus,
    StopInput,
)
from dolphin_tracker.domain.visits import VisitState


class MapsConfig(ApiModel):
    google_maps_browser_key: str
    google_map_id: str = ""  # Google Cloud Map ID (vector map, advanced markers); "" uses the default raster map


class GeocodeResult(ApiModel):
    ok: bool
    status: str | None = None
    formatted: str = ""
    lat: float | None = None
    lng: float | None = None
    addr: str = ""
    city: str = ""
    state: str = ""
    zip: str = ""
    partial: bool = False
    suggestions: list[str] = Field(default_factory=list)
    error: str = ""
    # How it was verified: "" (Geocoding as typed), "places" (the business by name), "state_highway" (the road
    # written as Google stores it, e.g. FL-40) or "autocomplete" (one of Google Maps' suggestions).
    matched_by: str = ""


class PlaceHit(ApiModel):
    """A place Google Search lists for a store: its name, address and exact pin."""

    place_id: str = ""
    name: str = ""
    formatted: str = ""
    lat: float
    lng: float
    addr: str = ""
    city: str = ""
    state: str = ""
    zip: str = ""


class PickedPlace(ApiModel):
    """A place the person picked from a Google search: the store is saved at its pin, without geocoding again."""

    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    formatted: str = Field(default="", max_length=500)


class Suggestions(ApiModel):
    suggestions: list[str]


class ImportJobCreate(ApiModel):
    filename: str = Field(min_length=1, max_length=255)
    content_type: str = Field(default="application/octet-stream", max_length=255)
    project_id: str | None = None  # set when appending to an existing project
    # A new single-PA project's PA (typed before the upload): stores we already know are matched within their PA.
    pa: str = Field(default="", max_length=500)


class ImportJobCreated(ApiModel):
    job_id: str
    upload_url: str  # presigned S3 PUT, or /api/jobs/{job_id}/upload in local mode
    upload_key: str


class SkippedStop(ApiModel):
    """A submitted stop that was not written because it repeats another (STORE-MODEL §1.4)."""

    index: int  # position in the submitted list
    external_id: str
    store_name: str
    addr: str
    reason: Literal["external_id", "address"]


class ProjectCreated(ApiModel):
    project: Project
    skipped: list[SkippedStop] = Field(default_factory=list)  # duplicates by ExtID, then address


class JobAccepted(ApiModel):
    job_id: str


class Pin(ApiModel):
    uid: str
    lat: float
    lng: float
    status: ScreenStatus
    store_name: str
    installer: str
    day: int
    route_plan_id: str = ""  # the active plan holding the store: the "In route" overlay
    visit_state: VisitState = VisitState.NONE  # sticks visited since the store's latest plan
    screen_statuses: list[ScreenStatus] = Field(default_factory=list)  # one per screen row (the map's Screens view)
    # The full-page map's pop-up, as the stores table shows them: ExtID (else the minted id), the street, and the
    # city / state as shown (place_city / place_state).
    display_id: str = ""
    addr: str = ""
    city: str = ""
    state: str = ""
    zip: str = ""


class StoreDetailsUpdate(ApiModel):
    """Detail edit (STORE-MODEL §2, "editable in planner"). Omitted keys are unchanged; `fields` merges per key
    into the stop's extra fields. Anything else (ExtID, PA, routing, progress, screens) is a 422."""

    model_config = ConfigDict(extra="forbid")

    # The person picked this Google place for the (changed) address: no address check, the store goes at its pin.
    place: PickedPlace | None = None
    store_name: str | None = Field(default=None, max_length=300)
    addr: str | None = Field(default=None, max_length=500)
    city: str | None = Field(default=None, max_length=200)
    state: str | None = Field(default=None, max_length=50)
    zip: str | None = Field(default=None, max_length=20)
    dma: str | None = Field(default=None, max_length=200)
    venue_type: str | None = Field(default=None, max_length=200)
    onsite_contact_name: str | None = Field(default=None, max_length=200)
    onsite_contact_phone: str | None = Field(default=None, max_length=50)
    owner_name: str | None = Field(default=None, max_length=200)
    owner_phone: str | None = Field(default=None, max_length=50)
    owner_email: str | None = Field(default=None, max_length=200)
    best_contact_time: str | None = Field(default=None, max_length=200)
    preferred_language: str | None = Field(default=None, max_length=100)
    products_to_avoid: str | None = Field(default=None, max_length=2000)
    store_ssid: str | None = Field(default=None, max_length=200)
    store_ssid_password: str | None = Field(default=None, max_length=200)
    installation_notes: str | None = Field(default=None, max_length=5000)
    image_url: str | None = Field(default=None, max_length=5000)
    cms_details_added: bool | None = None
    outlet_status: str | None = Field(default=None, max_length=20)
    install_type: str | None = Field(default=None, max_length=20)
    committed_dolphin_screens: int | None = Field(default=None, ge=0)  # null clears it (unknown)
    committed_store_tvs: int | None = Field(default=None, ge=0)
    wall_mounts_needed: int | None = Field(default=None, ge=0)
    wall_24_mounts_needed: int | None = Field(default=None, ge=0)
    screens_used: int | None = Field(default=None, ge=0)
    mounts_used: int | None = Field(default=None, ge=0)
    ceiling_mounts_needed: int | None = Field(default=None, ge=0)
    tv_mounts_needed: int | None = Field(default=None, ge=0)
    preferred_area: str | None = Field(default=None, max_length=500)
    ceiling_type: str | None = Field(default=None, max_length=200)
    ceiling_height: str | None = Field(default=None, max_length=100)
    nearest_power_outlet: str | None = Field(default=None, max_length=500)
    ethernet_route: str | None = Field(default=None, max_length=500)
    blocked_dates_notes: str | None = Field(default=None, max_length=2000)
    preferred_install_datetime: str | None = Field(default=None, max_length=500)
    spot_visible: bool | None = None  # tri-state: null = unknown
    power_within_6ft: bool | None = None
    ethernet_possible: bool | None = None
    low_volume_audio_ok: bool | None = None
    ceiling_suitable: bool | None = None
    fields: dict[str, Any] | None = None


class ScreensUpdate(ApiModel):
    """The full list of a store's screen rows (PUT replaces it). Send `id` back to keep a row's identity."""

    model_config = ConfigDict(extra="forbid")

    screens: list[ScreenInput] = Field(min_length=1, max_length=200)
    updated_by: str = Field(default="", max_length=200)


class ProgressUpdate(ApiModel):
    """Field progress other than status (status is per screen: PUT …/screens)."""

    model_config = ConfigDict(extra="forbid")

    comment: str | None = Field(default=None, max_length=2000)
    review_notes: str | None = Field(default=None, max_length=2000)  # "" clears them
    additional_task: bool | None = None
    installer_name: str | None = Field(default=None, max_length=200)
    updated_by: str | None = Field(default=None, max_length=200)
    # True: ignore the done store's missing screens for its current numbers ("Ignore mismatch"); False: undo that.
    ignore_mismatch: bool | None = None


class FilterOption(ApiModel):
    value: str  # "" = unassigned (installer, technician) or no tag
    count: int  # stores with this value, under the other active filters


class StoreFilterOptions(ApiModel):
    """Per filter, the values present (STORE-MODEL §5). An empty list: no store has a value; grey it out."""

    status: list[FilterOption]
    installer: list[FilterOption]
    pa: list[FilterOption]
    state: list[FilterOption]
    city: list[FilterOption]
    dma: list[FilterOption]
    venue_type: list[FilterOption]
    dd_code: list[FilterOption]
    screen_size: list[FilterOption]
    route: list[FilterOption]
    visit: list[FilterOption]
    bucket: list[FilterOption]
    install_type: list[FilterOption]
    technician: list[FilterOption]
    mount: list[FilterOption]
    fulfilled: list[FilterOption]
    review: list[FilterOption]
    # The four store numbers (screens committed / installed, mounts needed / installed) are comparison filters
    # ("gt:2"), not listed here.
    committed_over_installed: list[FilterOption]  # "Yes" / "No"
    tag: list[FilterOption]  # every tag of the project (count may be 0), stale tags, then "" = no tag
    # Per filterable select field (Settings → Store fields), its options with counts; "" = no value.
    fields: dict[str, list[FilterOption]] = {}


class FieldCheck(ApiModel):
    """How one extra field's stored values read as a type: stores with a value, how many cannot be read."""

    filled: int
    unreadable: int
    examples: list[str]  # a few of the unreadable values


class StoreFieldSpec(ApiModel):
    """One first-class store attribute as the drawer shows it (`domain/validation.STORE_FIELDS`, §3 order)."""

    name: str
    label: str
    group: Literal[
        "WiFi", "Identity & address", "Contacts", "Installation", "Site notes", "Site checklist", "Screens", "Pictures"
    ]
    kind: Literal["text", "multiline", "phone", "email", "url", "select", "int", "bool", "tristate"]
    editable: bool
    required: bool
    options: list[str]


class StateCount(ApiModel):
    state: str
    count: int


class HardwareCounts(ApiModel):
    """Installed hardware under the filters: one stick per installed screen; Dolphin screens by model."""

    installed_screens: int
    installed_stores: int
    installed_dolphin_by_model: dict[str, int]
    # Screens with a mount chosen, by the piece it is: wall_24 (a 24 inch screen), wall_other, ceiling.
    mounts: dict[str, int] = Field(default_factory=dict)
    # Mounts on installed screens by size and kind ('24"|wall', '43"|ceiling'): with the mount prices, their cost.
    installed_mounts: dict[str, int] = Field(default_factory=dict)


class StoreOverview(ApiModel):
    """What the Stores page shows beside its table, in one answer (one read of the stores instead of four)."""

    pins: list[Pin]
    filters: StoreFilterOptions
    by_state: list[StateCount]
    hardware: HardwareCounts


class ProjectUpdate(ApiModel):
    """Metadata edit. Installers change only through the installer endpoints; routing state only through jobs."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=200)
    pa: str | None = Field(default=None, max_length=500)
    device_pa: str | None = Field(default=None, max_length=500)  # the device report's PA name; "" stops syncing
    project_type: ProjectType | None = None
    field_agent: str | None = Field(default=None, max_length=200)
    partner_account: str | None = Field(default=None, max_length=200)
    pa_percentage: float | None = Field(default=None, ge=0, le=100)
    dolphin_percentage: float | None = Field(default=None, ge=0, le=100)
    store_percentage: float | None = Field(default=None, ge=0, le=100)
    fa_percentage: float | None = Field(default=None, ge=0, le=100)
    hardware_costs: HardwareCosts | None = None  # the whole set at once
    field_schema: list[FieldDef] | None = None
    builtin_filters: list[str] | None = Field(default=None, max_length=100)  # built-in details shown as filters
    expected_version: int | None = Field(default=None, description="409 if the project has moved past this version")


class ExternalIdSet(ApiModel):
    model_config = ConfigDict(extra="forbid")

    external_id: str = Field(min_length=1, max_length=100)


class StoreTagSet(ApiModel):
    """A store's tag: one of the project's tag options, or "" to clear it."""

    model_config = ConfigDict(extra="forbid")

    tag: str = Field(max_length=100)


class TagOptionsUpdate(ApiModel):
    """The project's tag options, the whole list at once (Settings)."""

    model_config = ConfigDict(extra="forbid")

    tag_options: list[str] = Field(max_length=100)


class ReviewAdd(ApiModel):
    """How to place a reviewed record that joins no existing store: the person's address (checked with Google),
    a Google place they picked, or add it anyway (flagged for an address check). All optional."""

    model_config = ConfigDict(extra="forbid")

    address: str = Field(default="", max_length=500)
    place: PlaceHit | None = None
    add_anyway: bool = False


class DeviceOverwrite(ApiModel):
    """Which device-report values to copy into the store's own fields; `location` is lat/lng."""

    model_config = ConfigDict(extra="forbid")

    fields: list[Literal["store_name", "addr", "city", "state", "zip", "dma", "venue_type", "location"]] = Field(
        min_length=1
    )


class AppendStops(ApiModel):
    stops: list[StopInput] = Field(min_length=1, max_length=5000)
    pa: str = Field(default="", max_length=500)
    import_mapping: dict[str, str] = Field(default_factory=dict)  # merged into project.import_mappings
    import_job_id: str = Field(default="", max_length=64)  # the import job the stops came from: its sheet is kept


class StoreAdd(ApiModel):
    """One store typed in by hand (the Stores page's "Add store"). Checked like a sheet row: ExtID, store name and
    address are required, the ExtID and the address must be new to the project, and Google must verify the address."""

    external_id: str = Field(max_length=100)
    store_name: str = Field(max_length=300)
    addr: str = Field(max_length=500)
    city: str = Field(default="", max_length=200)
    state: str = Field(default="", max_length=50)
    zip: str = Field(default="", max_length=20)


class AppendResult(ApiModel):
    appended: int
    skipped: list[SkippedStop]
    total: int


class InstallerAdd(ApiModel):
    name: str = Field(min_length=1, max_length=200)


class InstallerRename(ApiModel):
    old_name: str = Field(min_length=1, max_length=200)
    new_name: str = Field(max_length=200)


class StopReassign(ApiModel):
    installer: str = Field(min_length=1, max_length=200)


class ReassignResult(ApiModel):
    old_installer: str
    installer: str
    changed: list[str]  # uids whose installer/day/seq changed


class HealthResponse(ApiModel):
    status: Literal["ok"]
    env: str
    db: bool
    ts: str


class ImportSummary(ApiModel):
    total: int
    valid: int
    needs_review: int
    invalid: int
    duplicates: int = 0  # rows repeating an earlier row of the sheet (by ExtID, then PA + address)
    known: int = 0  # rows for a store we already know: its address and/or DD codes were reused


class ImportScreen(ApiModel):
    stick_number: str
    venue_id: str
    status: ScreenStatus


class ImportRow(ApiModel):
    """One verified spreadsheet row (AGENT-HANDOFF §3.4)."""

    index: int
    address: str  # as uploaded
    store_name: str
    external_id: str = ""  # ExtID, normalised
    pa: str
    status: Literal["valid", "needs_review", "invalid"]
    confidence: int
    verified_by: list[str]
    formatted: str
    addr: str
    city: str
    state: str
    zip: str
    lat: float | None
    lng: float | None
    # "sheet": geocoding failed, the sheet's lat/lng kept. "known": a store we already know, Google was not asked.
    coordinates_source: Literal["", "geocode", "sheet", "known"] = ""
    place_name: str
    suggestions: list[str]
    error: str
    venue_status: ScreenStatus  # the sheet's status (STATUS, else Shipment / Device status)
    venue_status_valid: bool
    venue_status_raw: str
    installer_name: str = ""  # the sheet's Technician
    details: dict[str, Any] = Field(default_factory=dict)  # first-class store attributes the sheet has (§2)
    screens: list[ImportScreen] = Field(default_factory=list)
    problems: dict[str, str] = Field(default_factory=dict)  # attribute → why the sheet value needs fixing
    duplicate_of: int | None = None  # index of the earlier row this one repeats
    duplicate_reason: Literal["", "external_id", "address"] = ""
    fields: dict[str, str]  # unrecognised columns ("Other imported data"), keyed by normalised header
    # A store we already know (another project's, or the CMS data's): what was taken from it, in words; where
    # the address came from; and the known screens (already merged into `screens`).
    reused: str = ""
    known_address: str = ""
    known_screens: list[ImportScreen] = Field(default_factory=list)
    known_screens_from: str = ""


class ImportMapping(ApiModel):
    """A re-pointed column mapping for a finished import: every sheet column → field ("" other data, "-" ignore)."""

    mapping: dict[str, str]


class ImportResult(ApiModel):
    columns: list[str]
    mapping: dict[str, str] = Field(default_factory=dict)  # column → field ("" other data, "-" ignored)
    address_column: str
    store_column: str | None
    extra_columns: list[str]
    summary: ImportSummary
    pa_names: list[str]
    rows: list[ImportRow]


class NameCreate(ApiModel):
    value: str = Field(min_length=1, max_length=200)


class InstallerSave(ApiModel):
    """An installer's details (the Installers page). `allow_no_phone` saves one without a phone number (it is then
    flagged); `must_be_new` refuses a name that is already listed (Add, as opposed to Edit)."""

    phone: str = Field(default="", max_length=50)
    phone2: str = Field(default="", max_length=50)
    email: str = Field(default="", max_length=200)
    email2: str = Field(default="", max_length=200)
    shipping_address: str = Field(default="", max_length=500)
    allow_no_phone: bool = False
    must_be_new: bool = False
    # Edit only: the installer's new name. Store records and active route plans that name them follow.
    new_name: str = Field(default="", max_length=200)


class InstallerMap(ApiModel):
    """Map `name` (on store records, not an installer) to the installer `to`."""

    name: str = Field(min_length=1, max_length=200)
    to: str = Field(min_length=1, max_length=200)


class ScreenSheetUpload(ApiModel):
    """A screen cost sheet (.csv or .xlsx) sent whole, base64; `apply` writes what the preview showed."""

    filename: str = Field(min_length=1, max_length=300)
    content_base64: str = Field(min_length=1, max_length=4_200_000)
    apply: bool = False


class CategoriesUpdate(ApiModel):
    categories: list[Category] = Field(max_length=100)


class FacetValue(ApiModel):
    value: str
    count: int
    label: str = ""


class PoolFacets(ApiModel):
    states: list[FacetValue]
    cities: list[FacetValue]
    projects: list[FacetValue]
    dmas: list[FacetValue] = Field(default_factory=list)
    statuses: list[FacetValue] = Field(default_factory=list)
    buckets: list[FacetValue] = Field(default_factory=list)  # the status groups the map shows
    pas: list[FacetValue] = Field(default_factory=list)
