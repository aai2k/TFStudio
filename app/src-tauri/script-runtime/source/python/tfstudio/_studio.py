"""TFStudio(): the TFStudio a program starts, with its designs, materials and
the app that is open."""

import numbers

from ._calls import Calls
from ._coatings import codev_coating_file, zemax_coating_file
from ._color import Color, ColorDifference
from ._design import Design
from ._errors import TFStudioError
from ._material_dispersion import MaterialDispersion
from ._measured import ellipsometry_file, spectrum_file
from ._names import api_names
from ._refusals import Words, refuse_arguments, worded
from ._standalone_optics import StandaloneOptics

# How designs may name a built-in material besides its bare id: the form the
# Design Editor and stack() write, which findMaterials does not list.
BUILTIN = "builtin:"
# material.dispersion() takes the range as its arguments.
_DISPERSION_WORDS = Words("materialDispersion", "dispersion", hidden=("from", "to"))
_DISPERSION_OPTIONS = ("thickness",)
# The coating writers take the range as start and end, the API's from and to.
_RANGE_NAMES = {"start": "from", "end": "to"}
_ZEMAX_SAVE_OPTIONS = ("name", "thickness", "wavelength", "start", "end", "step", "scope", "side", "overwrite")
_ZEMAX_SAVE_WORDS = Words("saveZemaxCoating", "save_zemax_coating", names={"from": "start", "to": "end"})
_CODEV_SAVE_OPTIONS = ("title", "save_name", "start", "end", "step", "angles", "wavelength", "side", "overwrite")
_CODEV_SAVE_WORDS = Words("saveCodevCoating", "save_codev_coating", names={"from": "start", "to": "end"})


def _range_options(options):
    """A coating writer's keywords by the API's names, start and end as from and to."""
    return api_names({_RANGE_NAMES.get(name, name): value for name, value in options.items()})


class Material:
    """A material of TFStudio's catalogs, as tf.materials gives it.

    Example::

        tio2 = tf.materials["TiO2"]
        print(tio2.id, tio2.name, tio2.catalog, tio2.nk(550))
    """

    def __init__(self, calls, found):
        self._calls = calls
        self._found = found

    @property
    def id(self):
        """The id designs name the material by: a built-in material's short
        id, such as TiO2, which can differ from its name, such as
        TiO2 (anatase); or catalog:key for a material of another catalog. A
        design may also hold a built-in material as builtin:TiO2, the form
        the Design Editor and stack() write, which tf.materials takes too.

        Example::

            design = tf.new_design("AR")
            design.layers.append(tf.materials["MgF2"].id, 95)
            print(design.layers[1].material)
        """
        return self._found["id"]

    @property
    def name(self):
        """The name the app shows.

        Example::

            print(tf.materials["TiO2"].name)
        """
        return self._found["name"]

    @property
    def catalog(self):
        """The catalog the material is in, "builtin" for a built-in one.

        Example::

            print(tf.materials["TiO2"].catalog)
        """
        return self._found["catalog"]

    def nk(self, wavelengths):
        """n and k of the material, as the Material Dispersion window shows
        them; outside the range its data cover they are held at the edge
        value or extrapolated.

        Args:
            wavelengths: One wavelength, nm, or several.

        Returns:
            (n, k) for one wavelength; for several, (ns, ks), a list of n and
            a list of k, one of each per wavelength.

        Raises:
            TFStudioError: a wavelength of 0 or less.

        Example::

            n, k = tf.materials["TiO2"].nk(550)
            ns, ks = tf.materials["TiO2"].nk([400, 550, 700])
            print(n, k, ns, ks)
        """
        one = isinstance(wavelengths, numbers.Real)
        with worded(Words("materialNK", "nk")):
            nk = self._calls.materialNK(self.id, [wavelengths] if one else list(wavelengths))["nk"]
        n, k = [point["n"] for point in nk], [point["k"] for point in nk]
        return (n[0], k[0]) if one else (n, k)

    @property
    def range(self):
        """The range of wavelengths the material's data cover, [first, last]
        in nm, or None when it states none, as a formula with no stated
        range.

        Example::

            print("TiO2 has data from", tf.materials["TiO2"].range)
        """
        # materialNK reports the range beside n and k; the wavelength asked is any one.
        return self._calls.materialNK(self.id, [550])["rangeNm"]

    def dispersion(self, start=None, end=None, **options):
        """Phase, group delay, GDD, CDC and TOD of light through a slab of
        the material, and its group index, against wavelength, as the
        Material Dispersion window computes them: φ = −(d/c)·ω·n of the slab
        of thickness d and its derivatives against ω, from the material's
        formula or its table read as the app reads it, so the values are
        analytic at each wavelength and the phase is absolute. The
        wavelengths are the window's, 2000 steps over the range and never
        finer than 0.2 nm, with a sample on each table knot in range. Light
        the slab absorbs to an optical depth above 50 leaves no value.

        Args:
            start: The first wavelength, nm. Default 400.
            end: The last wavelength, nm, above start. Default 1100.
            thickness: The slab's thickness, mm, from 1e-9 (1 pm) to 100000
                (100 m). Default 1.

        Returns:
            A MaterialDispersion.

        Raises:
            TFStudioError: a range that is not one, or a thickness outside
                1e-9 to 100000 mm.

        Example::

            d = tf.materials["BK7"].dispersion(700, 900, thickness=2)
            print("2 mm of BK7: GDD from", round(d.gdd.min(), 1), "to", round(d.gdd.max(), 1), "fs²")
        """
        refuse_arguments("dispersion", options, ("from", "to"), _DISPERSION_OPTIONS)
        with worded(_DISPERSION_WORDS):
            return MaterialDispersion(self._calls.materialDispersion(
                self.id, api_names({**options, "from": start, "to": end})))

    def __repr__(self):
        return "<Material {} ({}, {})>".format(self.id, self.name, self.catalog)


class Materials:
    """The materials of TFStudio's catalogs: the built-in ones and those of
    the catalogs in the data folder.

    Example::

        n, k = tf.materials["TiO2"].nk(550)
        print(n, k, len(tf.materials.find("SiO2")))
    """

    def __init__(self, calls):
        self._calls = calls

    def __getitem__(self, id_or_name):
        """The material with this id, or else with this name. A built-in
        material's id may be given as builtin:TiO2, as a layer's material can
        hold it.

        Args:
            id_or_name: The material's id, or its name.

        Returns:
            A Material.

        Raises:
            TFStudioError: no material with this id or name, or several with
                this name and none with this id.

        Example::

            print(tf.materials["TiO2"])
        """
        key = id_or_name[len(BUILTIN):] if str(id_or_name).startswith(BUILTIN) else id_or_name
        found = self._calls.findMaterials(key)
        exact = [m for m in found if m["id"] == key] or [m for m in found if m["name"] == id_or_name]
        if len(exact) == 1:
            return Material(self._calls, exact[0])
        if exact:
            raise TFStudioError("materials: {} materials are named {!r}: take one by its id, {}"
                                .format(len(exact), id_or_name, ", ".join(m["id"] for m in exact)))
        raise TFStudioError("materials: no material has the id or name {!r}; tf.materials.find({!r}) lists those "
                            "whose id or name holds it".format(id_or_name, id_or_name))

    def find(self, text=""):
        """The materials whose id or name holds `text`, in upper or lower case.

        Args:
            text: The text to look for; empty finds every material. Default "".

        Returns:
            The materials found, each a Material.

        Example::

            for m in tf.materials.find("TiO2"):
                print(m.id, m.catalog)
        """
        return [Material(self._calls, found) for found in self._calls.findMaterials(text)]

    def __repr__(self):
        return "<Materials: tf.materials[id or name], tf.materials.find(text)>"


class AppDesign:
    """A design open in the TFStudio app, as tf.app.designs() lists it.

    Example::

        import tfstudio

        with tfstudio.TFStudio(live=True) as tf:
            for d in tf.app.designs():
                print(d.id, d.name, d.active)
    """

    def __init__(self, listed):
        self._listed = listed

    @property
    def id(self):
        """The design's id in the app, which tf.app.open_design() takes.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                first = tf.app.designs()[0]
                print(first.id, tf.app.open_design(first.id).name)
        """
        return self._listed["appDesignId"]

    @property
    def name(self):
        """The design's name.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                print([d.name for d in tf.app.designs()])
        """
        return self._listed["name"]

    @property
    def folder(self):
        """The project folder the design is in, as the Project Explorer shows
        it, or None.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                for d in tf.app.designs():
                    print(d.name, d.folder)
        """
        return self._listed.get("folder")

    @property
    def active(self):
        """True for the design open in the app now, the only one push() can
        write.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                print([d.name for d in tf.app.designs() if d.active])
        """
        return self._listed["active"]

    @property
    def unsaved(self):
        """True when the design has changes not saved to its file.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                print([d.name for d in tf.app.designs() if d.unsaved])
        """
        return self._listed.get("unsaved")

    @property
    def layer_count(self):
        """How many layers the design's front has.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                for d in tf.app.designs():
                    print(d.name, d.layer_count)
        """
        return self._listed.get("frontLayers")

    @property
    def back_layer_count(self):
        """How many layers the design's back has.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                for d in tf.app.designs():
                    print(d.name, d.back_layer_count)
        """
        return self._listed.get("backLayers")

    def __repr__(self):
        return "<AppDesign {} {!r}{}>".format(self.id, self.name, ", open" if self.active else "")


class App:
    """The TFStudio app that is open, for a TFStudio() started with
    live=True, while the app listens for programs: click Interactive on its
    Optimization tab first. The app's window then waits for the program
    until Terminate is clicked there, and names it as this Python's
    executable, python.exe on Windows. Terminate lets the program go: the
    app then refuses it with "off", even while it listens for programs,
    until Interactive is clicked again. A design read here is changed as
    any design is, and design.push() writes it back as one step the app
    can undo.

    Example::

        import tfstudio

        with tfstudio.TFStudio(live=True) as tf:
            design = tf.app.open_design()
            design.layers[1].thickness += 5
            design.push()
            print("Layer 1 of", design.name, "is now", design.layers[1].thickness, "nm")
    """

    def __init__(self, calls):
        self._calls = calls

    def designs(self):
        """The designs the app holds.

        Returns:
            A list of AppDesign.

        Raises:
            TFStudioError: a TFStudio() started without live=True.
            AppError: the app cannot be reached, with code "off" when it is
                closed or not listening for this program, "denied" when
                Deny was clicked there for this program.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                for d in tf.app.designs():
                    print(d.name, "(open)" if d.active else "")
        """
        with worded(Words("app.designs", "designs")):
            listed = self._calls.app("designs")["designs"]
        return [AppDesign(design) for design in listed]

    def open_design(self, design=None):
        """A copy of a design the app holds, to change and push() back.

        Args:
            design: The design's id or name, or an AppDesign from designs().
                Default: the design open in the app.

        Returns:
            A Design.

        Raises:
            TFStudioError: a TFStudio() started without live=True, an id or
                name the app holds no design of, or a name several designs
                have.
            AppError: the app cannot be reached, or holds no design.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                design = tf.app.open_design()
                print("The open design:", design.name, len(design.layers), "layers")
                last = tf.app.open_design(tf.app.designs()[-1].name)
                print("By name:", last.name)
        """
        options = None if design is None else {"appDesignId": self._app_design_id(getattr(design, "id", design), "open_design")}
        with worded(Words("app.read", "open_design")):
            answer = self._calls.app("read", options)
        return Design(self._calls, answer["design"], (answer["appDesignId"], answer["revision"]))

    def folders(self):
        """The app's project folders, each as its path under Projects, as
        add() takes it, empty ones included.

        Returns:
            A list of str.

        Raises:
            TFStudioError: a TFStudio() started without live=True.
            AppError: the app cannot be reached.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                print(tf.app.folders())
        """
        with worded(Words("app.designs", "folders")):
            return self._calls.app("designs")["folders"]

    def select(self, design):
        """Opens a design the app holds, as a click on its row in the
        Project Explorer does, so it becomes the design push() writes to.

        Args:
            design: The design's id or name, an AppDesign from designs(), or
                a Design read from or added to the app.

        Returns:
            The AppDesign, now the open one.

        Raises:
            TFStudioError: a TFStudio() started without live=True, an id or
                name the app holds no design of, a name several designs
                have, or a Design not read from the app.
            AppError: the app cannot be reached.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                first = tf.app.select(tf.app.designs()[0])
                print("Open now:", first.name, first.active)
        """
        options = {"appDesignId": self._target(design, "select")}
        with worded(Words("app.select", "select")):
            return AppDesign(self._calls.app("select", options))

    def add(self, design=None, folder=None):
        """Adds a design to a project folder of the app, written there as a
        .tfs file, and opens it. A name the folder already holds gets a
        number after it.

        Args:
            design: The Design to add, which then holds what the app holds
                and is linked to it, so its push() writes there. Default: a
                blank design, as New Design makes it.
            folder: The project folder, as folders() lists it. Default: the
                folder selected in the app's Project Explorer, or the first.

        Returns:
            The Design added, linked to the app.

        Raises:
            TFStudioError: a TFStudio() started without live=True, or a
                design holding NaN or infinity.
            AppError: the app cannot be reached, with code "noFolder" for a
                folder the app does not have, or "failed" when the file
                could not be written.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                design = tf.new_design("Mirror 550")
                design.stack("(HL)^4 H", H="TiO2", L="SiO2")
                tf.app.add(design)
                design.layers[1].thickness += 1
                design.push()
                print("Added", design.name, "with", len(design.layers), "layers")
        """
        options = {}
        if design is not None:
            options["design"] = design._data
        if folder is not None:
            options["folder"] = folder
        with worded(Words("app.add", "add")):
            answer = self._calls.app("add", options)
        linked = (answer["appDesignId"], answer["revision"])
        if design is None:
            return Design(self._calls, answer["design"], linked)
        design._data = answer["design"]
        design._app = linked
        return design

    def delete(self, design):
        """Deletes a design the app holds, as Delete in its Project Explorer
        does but with no question: its file goes to the Recycle Bin, from
        where it can be restored. Undo in the app does not bring it back.

        Args:
            design: The design's id or name, an AppDesign from designs(), or
                a Design read from or added to the app.

        Raises:
            TFStudioError: a TFStudio() started without live=True, an id or
                name the app holds no design of, a name several designs
                have, or a Design not read from the app.
            AppError: the app cannot be reached, or deleted nothing: with
                code "unsaved" when the design has edits that are not saved,
                which the Recycle Bin's copy would not have, "noBin" when the
                Recycle Bin did not take its file, or "failed".

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                was_open = [d for d in tf.app.designs() if d.active]
                scratch = tf.app.add()
                tf.app.delete(scratch)
                if was_open:
                    tf.app.select(was_open[0])
                print(len(tf.app.designs()), "designs in the app")
        """
        options = {"appDesignId": self._target(design, "delete")}
        with worded(Words("app.delete", "delete")):
            self._calls.app("delete", options)

    def _target(self, design, method):
        """The app's id for `design`, as select() and delete() take it."""
        if isinstance(design, Design):
            if design._app is None:
                raise TFStudioError("{}: this design was not read from the TFStudio app; give the id or name of one "
                                    "tf.app.designs() lists".format(method))
            return design._app[0]
        return self._app_design_id(getattr(design, "id", design), method)

    def _app_design_id(self, id_or_name, method):
        with worded(Words("app.designs", method)):
            listed = self._calls.app("designs")["designs"]
        exact = [d for d in listed if d["appDesignId"] == id_or_name] or [d for d in listed if d["name"] == id_or_name]
        if len(exact) == 1:
            return exact[0]["appDesignId"]
        if exact:
            raise TFStudioError("{}: {} designs in the app are named {!r}: give one of their ids, {}"
                                .format(method, len(exact), id_or_name, ", ".join(d["appDesignId"] for d in exact)))
        raise TFStudioError("{}: the app holds no design with the id or name {!r}; tf.app.designs() "
                            "lists them".format(method, id_or_name))

    def __repr__(self):
        return "<App: tf.app.designs(), tf.app.open_design(), tf.app.folders(), tf.app.select(), tf.app.add(), tf.app.delete()>"


class TFStudio(StandaloneOptics):
    """TFStudio, started by this program with no window, computing as the
    app does. A with block ends it at its end, and close() ends it too.
    Without either, it ends once the program holds neither it nor anything
    it gave: a design, a material, tf.materials or tf.app. A design returned
    from a function that made its own TFStudio() therefore still computes.

    Args:
        exe: TFStudio's executable. Default: the one TFSTUDIO_EXE names,
            else the TFStudio this package came with, else the TFStudio the
            installer recorded.
        live: True links it to the TFStudio app that is open, whose designs
            tf.app reads and writes. Default False.
        data_dir: A TFStudio data folder whose material catalogs it uses in
            place of the app's. Default: the app's.

    Raises:
        ServerError: TFStudio was not found, could not start, or speaks
            another protocol than this package.

    Example::

        import tfstudio

        with tfstudio.TFStudio() as tf:
            design = tf.new_design("Mirror")
            design.stack("(HL)^4 H")
            print(max(design.spectrum(400, 700).R))
    """

    def __init__(self, exe=None, *, live=False, data_dir=None):
        self._use(Calls(exe, live, data_dir))

    @classmethod
    def _on(cls, calls):
        """A TFStudio on `calls`, the Calls of a server that is running
        already, as the Script Console gives the script it runs
        (_console.py)."""
        tf = cls.__new__(cls)
        tf._use(calls)
        return tf

    def _use(self, calls):
        self._calls = calls
        self._materials = Materials(calls)
        self._app = App(calls)
        self._design = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    @property
    def design(self):
        """In the Script Console, the design open in the app when the script
        started, a Design, or None when none was open; None in a program.
        When the script ends, the design left here, whether tf.design was
        changed in place or set to another Design, is applied to the open
        design as one step Undo takes back, if that design has not changed
        meanwhile. The open design
        keeps its name, which is its file's, so nothing is applied when the
        design holds what it started with but for its name.

        Example::

            if tf.design:
                print("The open design is", tf.design.name, "with", len(tf.design.layers), "front layers")
            else:
                print("No design is open")
        """
        return self._design

    @design.setter
    def design(self, design):
        self._design = design

    @property
    def info(self):
        """What the TFStudio serving this program said as it started, a
        dict: version, wasm (whether the WebAssembly kernel loaded),
        dataDir (the data folder, or None), unreadable (catalogs it could
        not read) and live.

        Example::

            print(tf.info["version"], tf.info["dataDir"])
        """
        return self._calls.info

    @property
    def materials(self):
        """The materials of TFStudio's catalogs, a Materials.

        Example::

            n, k = tf.materials["TiO2"].nk(550)
            print(n, k)
        """
        return self._materials

    @property
    def app(self):
        """The TFStudio app that is open, an App, for a TFStudio() started
        with live=True.

        Example::

            import tfstudio

            with tfstudio.TFStudio(live=True) as tf:
                print(tf.app.open_design().name)
        """
        return self._app

    def new_design(self, name="New Design", *, substrate="BK7", reference=550):
        """A new design as the app makes one: a bare substrate in air, with
        no layers, coated on the front and scored on its coated side.

        Args:
            name: The design's name. Default "New Design".
            substrate: The substrate material, by id. Default "BK7".
            reference: The reference wavelength, nm, at which stack formulas
                count quarter waves. Default 550.

        Returns:
            A Design.

        Raises:
            TFStudioError: a material id that resolves to nothing, or a
                reference wavelength of 0 or less.

        Example::

            design = tf.new_design("Mirror 550", substrate="BK7", reference=550)
            print(design)
        """
        with worded(Words("newDesign", "new_design", {"referenceWavelength": "reference"})):
            made = self._calls.newDesign({"name": name, "substrate": substrate, "referenceWavelength": reference})
        return Design(self._calls, made)

    def open_design(self, path):
        """A design read from a .tfs file, as File > Open reads it, with the
        same checks and repairs.

        Args:
            path: The file. A relative path is taken from the program's
                working folder: in the Script Console, the script's folder,
                or the data folder for a script not saved.

        Returns:
            A Design.

        Raises:
            TFStudioError: a file that cannot be read or does not hold a
                usable design.

        Example::

            import time

            name = "mirror-{}.tfs".format(time.time_ns())
            mirror = tf.new_design("Mirror")
            mirror.stack("(HL)^4 H")
            mirror.save(name)
            design = tf.open_design(name)
            print(design.name, len(design.layers), "layers, from", name)
        """
        return Design(self._calls, self._calls.openDesign(path))

    def color_difference(self, a, b):
        """How the colour `b` differs from the colour `a`, both as
        design.color() gives them, as the Differences view of the Color
        Evaluation window gives it: ΔL*, Δa* and Δb*, each b less a; ΔE*ab,
        the distance between the two in CIE L*a*b*; and ΔE00, CIEDE2000.
        L*a*b* is relative to the illuminant's white as the observer sees it,
        so two colours are compared only under one illuminant and one
        observer. The angle, polarization, side, design and whether each is R
        or T may differ: a colour against the same one at another angle is
        how far it shifts.

        Args:
            a: The colour compared against, a Color.
            b: The colour compared, a Color.

        Returns:
            A ColorDifference, a named tuple: dL, da and db, ΔL*, Δa* and Δb*,
            each b less a; dEab, ΔE*ab, √(ΔL*² + Δa*² + Δb*²); and dE00, ΔE00,
            the CIEDE2000 difference with kL, kC and kH of 1.

        Raises:
            TFStudioError: an a or b that is not a Color, such as the list
                env="all" gives.
            TFStudioError: two colours under different illuminants or
                observers.

        Example::

            design = tf.new_design("AR")
            design.stack("(HL)^2")
            shift = tf.color_difference(design.color(angle=0), design.color(angle=45))
            print("ΔL*", round(shift.dL, 2), "ΔE*ab", round(shift.dEab, 2), "ΔE00", round(shift.dE00, 2))
        """
        for name, colour in (("a", a), ("b", b)):
            if not isinstance(colour, Color):
                raise TFStudioError("color_difference: {} is a Color, as design.color() gives one; with env=\"all\" "
                                    "it gives a list of them".format(name))
        plain = [{"lab": c.lab._asdict(), "illuminant": c.illuminant, "observer": c.observer} for c in (a, b)]
        with worded(Words("colorDifference", "color_difference")):
            return ColorDifference(**self._calls.colorDifference(*plain))

    def read_spectrum_file(self, path, **options):
        """Reads a spectrum file as the Measured Spectra window's import
        reads it: a CSV or text table, one curve per column after the
        wavelength column, or a JCAMP-DX file, one curve per spectrum, each
        what the window would add to a design. The keywords take the place of
        the import panel's settings, which ask only what the file leaves
        unsaid: an angle or a polarization the file states, in its header
        lines or in a column's heading, is kept, as in the window.

        Args:
            path: The file. A relative path is taken as open_design() takes it.
            angle: The angle of incidence, degrees, for the curves whose file
                states none. Default: 0 where neither does.
            pol: "avg", "s" or "p", for the curves whose file states none.
                Default: "avg" where neither does. A column headed with its
                polarization, such as Rs, keeps it, and an A column headed
                with none is "avg".
            quantity: For a table, "T", "R" or "A" for every column. Default:
                what each column's heading says, and T where it says none.
            scale: For a table, how every column's values are written:
                "fraction", "percent" or "absorbance". Default: what the
                import makes of each column.
            x_unit: For a table, the unit of its wavelength column: "nm",
                "um", "cm-1" or "eV". Default: what the import makes of it.

        Returns:
            A SpectrumFile, a named tuple: format, "table" or "jcamp";
            file_name; x_unit, the unit a table's wavelengths were read in,
            or None; skipped_rows, lines of a table that held no row; and
            curves, each a MeasuredCurve, a named tuple of name, quantity,
            angle, pol, wavelength and values, the wavelengths in nm rising
            and R, T and A as fractions of 1, which design.compare_measured()
            takes.

        Raises:
            TFStudioError: a file that cannot be read or holds no spectrum the
                import reads, an option it does not take or a value an option
                cannot take, or for a JCAMP-DX file an option other than angle
                and pol.

        Example::

            import time

            name = "scan-{}.csv".format(time.time_ns())
            with open(name, "w") as f:
                f.write("Wavelength (nm),%R\\n450,2.1\\n550,0.9\\n650,1.8\\n")
            scan = tf.read_spectrum_file(name).curves[0]
            print(scan.name, scan.quantity, scan.wavelength, scan.values)
        """
        with worded(Words("readSpectrumFile", "read_spectrum_file")):
            return spectrum_file(self._calls.readSpectrumFile(path, api_names(options)))

    def read_ellipsometry_file(self, path, **options):
        """Reads an ellipsometer file as the Measured Ellipsometry window's
        import reads it: a table of a wavelength column and columns of Psi
        and Delta in degrees, each column typed as the window types it, the
        curves the window's Add all adds. The keywords take the place of the
        import panel's settings: an angle the file states, in its header
        lines or in a column's heading, is kept, as in the window, and the
        side its header states fills the panel, which side replaces.

        Args:
            path: The file. A relative path is taken as open_design() takes it.
            angle: The angle of incidence, degrees, for the columns whose file
                states none. Default: 70 where neither does.
            side: "front" or "back", the side measured. Default: the side the
                file's header states, or "front".
            delta_convention: The sign the file writes Delta in: "azzam" or
                "reversed", 360 degrees less it. Default "azzam".
            x_unit: The unit of the wavelength column: "nm", "um", "cm-1" or
                "eV". Default: what the import makes of it.
            quantities: Each column's type, in the file's order: "PSI", "DEL",
                or None for the type the import gives it; a column with no
                type is left out.

        Returns:
            An EllipsometryFile, a named tuple: file_name; x_unit, the unit
            the wavelengths were read in; skipped_rows, lines that held no
            row; and curves, each an EllipsometryCurve, a named tuple of name,
            quantity ("PSI" or "DEL"), angle, side, delta_convention (None for
            Psi), cos_delta (True for a Delta that looks like cos Delta),
            wavelength and values, the wavelengths in nm rising and the values
            in degrees, which design.add_measured_curves() and
            design.compare_measured() take.

        Raises:
            TFStudioError: a file that cannot be read or holds no table of
                numbers, an option it does not take or a value an option
                cannot take.

        Example::

            import time

            name = "witness-{}.csv".format(time.time_ns())
            with open(name, "w") as f:
                f.write("# AOI 65 deg, front side\\nWavelength (nm),Psi (deg),Delta (deg)\\n500,24.9,242.6\\n600,20.7,218.4\\n")
            psi, delta = tf.read_ellipsometry_file(name).curves
            print(psi.angle, psi.values, delta.values)
        """
        with worded(Words("readEllipsometryFile", "read_ellipsometry_file")):
            return ellipsometry_file(self._calls.readEllipsometryFile(path, api_names(options)))

    def export_measured_curves(self, design, path, **options):
        """Writes measured curves a design holds to a file as the Export tab
        writes them: Measured Spectra's for R, T and A, as CSV, its condition
        lines above the columns, or as JCAMP-DX; Measured Ellipsometry's for
        Psi and Delta, as CSV in degrees. Without keywords, the window's
        factory format: CSV, nm, R, T and A in percent.

        Args:
            design: The design, a Design.
            path: The file to write. A relative path is taken as
                open_design() takes it.
            curves: The names of the curves written, all R, T and A or all
                Psi and Delta. Default: every R, T and A curve the design
                holds, or its Psi and Delta when it holds none.
            format: "csv", or "jcamp" for JCAMP-DX, which R, T and A take.
                Default "csv".
            x_unit: The unit of the wavelength column: "nm", "um" or "cm-1"
                for R, T and A, "nm", "um" or "eV" for Psi and Delta. Default
                "nm".
            scale: For R, T and A, "percent" or "fraction". Default "percent".
            overwrite: True writes over a file that is already there.
                Default False.

        Raises:
            TFStudioError: a design that is not a Design or holds no measured
                curve, a name of a curve it does not hold, curves of both
                kinds, an option it does not take or a value an option cannot
                take, or a file that is already there, without overwrite.

        Example::

            import time

            name = "bench-{}.csv".format(time.time_ns())
            design = tf.new_design("AR")
            design.add_measured_curves({"name": "Bench R", "quantity": "R", "angle": 8,
                                        "wavelength": [450, 550, 650], "values": [0.021, 0.009, 0.018]})
            tf.export_measured_curves(design, name, scale="fraction")
            print(open(name).read())
        """
        if not isinstance(design, Design):
            raise TFStudioError("export_measured_curves: design is a Design, as tf.new_design() or tf.open_design() gives one")
        with worded(Words("exportMeasuredCurves", "export_measured_curves")):
            self._calls.exportMeasuredCurves(design._data, path, api_names(options))

    def save_zemax_coating(self, design, path, **options):
        """Writes one side of a design to a Zemax OpticStudio COATING.DAT
        file as the Zemax Coatings window's Export tab writes it: a MATE
        record for each material, n and k sampled every step nm from start to
        end and written in um with the imaginary index as -k, then one COAT
        record of the side's layers, from the incident medium side. The back
        is written from the exit medium to the substrate, so on either face
        the file means air to glass.

        Args:
            design: The design, a Design.
            path: The file to write. A relative path is taken as
                open_design() takes it.
            name: The name of the COAT record, written in capitals, every
                character but letters, digits, _ and . as _, and cut to 32
                characters. Default "TFSTUDIO_DESIGN".
            thickness: "absolute", each layer's physical thickness in um; or
                "relative", its optical thickness in waves of wavelength.
                Default "absolute".
            wavelength: The reference wavelength, nm, for relative
                thicknesses. Default 550.
            start: The first wavelength of the MATE records, nm. Default 400.
            end: The last wavelength of the MATE records, nm, above start.
                Default 800.
            step: The step of the MATE records, nm. Default 25.
            scope: "used", the materials the design uses, its media and
                substrate included; or "all", every material of the catalogs
                here as well. Default "used".
            side: "front" or "back". Default: the front, or the back of a
                design coated on the back alone.
            overwrite: True writes over a file that is already there.
                Default False.

        Raises:
            TFStudioError: a design that is not a Design, a side with no
                layers, an option it does not take or a value an option
                cannot take, a start and end that are not a range, a file that
                is already there, without overwrite, or a design that names a
                material that resolves to nothing.

        Example::

            import time

            name = "COATING-{}.DAT".format(time.time_ns())
            design = tf.new_design("AR")
            design.stack("0.5H L")
            tf.save_zemax_coating(design, name, name="AR", thickness="relative")
            text = open(name).read()
            print(text[text.index("COAT"):])
        """
        if not isinstance(design, Design):
            raise TFStudioError("save_zemax_coating: design is a Design, as tf.new_design() or tf.open_design() gives one")
        refuse_arguments("save_zemax_coating", options, ("from", "to"), _ZEMAX_SAVE_OPTIONS)
        with worded(_ZEMAX_SAVE_WORDS):
            self._calls.saveZemaxCoating(design._data, path, _range_options(options))

    def read_zemax_coating(self, path, wavelength=550):
        """Reads a Zemax OpticStudio COATING.DAT file as the Zemax Coatings
        window lists it: its MATE records, as the Materials tab lists them,
        and its coatings, as the Coatings tab lists them, a relative thickness
        given in nm at wavelength. Nothing is written to a catalog.

        Args:
            path: The file. A relative path is taken as open_design() takes it.
            wavelength: The wavelength, nm, at which a thickness the file
                gives in waves is converted to nm. Default 550.

        Returns:
            A ZemaxCoatingFile, a named tuple: file_name; materials, each a
            ZemaxMaterial, a named tuple of name, repeat (for a name the file
            defines more than once, a dict of index and count from 1; else
            None), imported_as (the name an import gives it), wavelength (nm,
            rising), n and k (0 or more); and coatings, each a ZemaxCoating, a
            named tuple of name, type ("stack", the only kind that imports, or
            "ideal", "table" or "encrypted") and layers, None but for a stack,
            each a ZemaxLayer, a named tuple of material, thickness (nm; None
            for a relative thickness whose material the file gives no index
            for), file_thickness (as the file writes it) and mode ("absolute"
            or "relative").

        Raises:
            TFStudioError: a file that cannot be read or holds neither a MATE
                record nor a coating, or a value wavelength cannot take.

        Example::

            import time

            name = "COATING-{}.DAT".format(time.time_ns())
            with open(name, "w") as f:
                f.write("MATE MGF2\\n0.4 1.39 0\\n0.8 1.38 0\\nMATE AL2O3\\n0.4 1.68 0\\n0.8 1.66 0\\nCOAT AR\\nMGF2 0.25 0\\nAL2O3 0.25 0\\n")
            for layer in tf.read_zemax_coating(name).coatings[0].layers:
                print(layer.material, round(layer.thickness, 2), "nm")
        """
        with worded(Words("readZemaxCoating", "read_zemax_coating")):
            return zemax_coating_file(self._calls.readZemaxCoating(path, api_names({"wavelength": wavelength})))

    def save_codev_coating(self, design, path, **options):
        """Writes one side of a design to a CODE V .seq command file as the
        CODE V Coatings window's Export tab writes it: the commands that enter
        the stack in the MULTILAYER option, thicknesses in nm from the
        incident medium side, layers of zero thickness left out, a MIC table
        of each material's n and k at up to 21 of the analysis wavelengths,
        and SAV, which has CODE V save it as a .mul. The back is written from
        the exit medium to the substrate.

        Args:
            design: The design, a Design.
            path: The file to write. A relative path is taken as
                open_design() takes it.
            title: TIT, the stack's title, cut to 80 characters, single
                quotes left out. Default: the design's name.
            save_name: The name SAV saves the .mul under, each run of
                characters but letters, digits, _ and - written as one _.
                Default: the design's name.
            start: The first analysis wavelength, nm. Default 400.
            end: The last analysis wavelength, nm, above start. Default 800.
            step: The step of the analysis wavelengths, nm; CODE V takes 100
                of them at most. Default 10.
            angles: ANG, the angles of incidence in degrees, 0 or more and
                below 90; CODE V takes 5 at most. Default [0].
            wavelength: REF, the reference wavelength, nm. Default: the
                design's reference wavelength.
            side: "front" or "back". Default: the front, or the back of a
                design coated on the back alone.
            overwrite: True writes over a file that is already there.
                Default False.

        Returns:
            What the writer noted, as the window lists it under the text: a
            material sampled on fewer wavelengths than it has, or an
            absorbing medium written without its k.

        Raises:
            TFStudioError: a design that is not a Design, a side with no
                layers, a stack past a limit of the MUL option (1000 layers,
                100 wavelengths, 5 angles), an option it does not take or a
                value an option cannot take, a start and end that are not a
                range, a file that is already there, without overwrite, or a
                design that names a material that resolves to nothing.

        Example::

            import time

            name = "ar-{}.seq".format(time.time_ns())
            design = tf.new_design("AR")
            design.stack("0.5H L")
            print(tf.save_codev_coating(design, name, angles=[0, 45]))
            print([line for line in open(name).read().splitlines() if line.strip().startswith(("COA", "SUB", "SAV"))])
        """
        if not isinstance(design, Design):
            raise TFStudioError("save_codev_coating: design is a Design, as tf.new_design() or tf.open_design() gives one")
        refuse_arguments("save_codev_coating", options, ("from", "to"), _CODEV_SAVE_OPTIONS)
        with worded(_CODEV_SAVE_WORDS):
            return self._calls.saveCodevCoating(design._data, path, _range_options(options))

    def read_codev_coating(self, path):
        """Reads a CODE V coating file, a .seq command file or a .mul CODE V
        saved, as the CODE V Coatings window's Import tab shows it: what the
        stack sets around its layers, and its layers from the incident medium
        side, a thickness the file gives in waves of REF given in nm. Nothing
        is written to a catalog.

        Args:
            path: The file; a name ending in .mul is read as a saved .mul, any
                other as commands. A relative path is taken as open_design()
                takes it.

        Returns:
            A CodevCoatingFile, a named tuple: file_name; title; reference,
            REF in nm; wavelengths, the analysis wavelengths in nm; angles, in
            degrees; incident and substrate, each a CodevIndex, a named tuple
            of label, n and k, a MIC material by its label with n and k None,
            or a constant index with label None; layers, each a CodevLayer, a
            named tuple of index (a CodevIndex), thickness (nm), code (its COA
            code: 100 frozen, 0 free, 1 to 99 coupled) and locked (whether
            the code is 100); and warnings, what the reader noted.

        Raises:
            TFStudioError: a file that cannot be read, or that does not enter
                a stack the reader can read, with what stopped it.

        Example::

            import time

            name = "ar-{}.seq".format(time.time_ns())
            with open(name, "w") as f:
                f.write("MUL\\nMDA\\nPHT Y\\nTIT 'AR'\\nWLG 400 700 50\\nREF 550\\nCOA 99.6 100 1.38\\nCOA 59.8 0 2.3\\nSUB 1.52\\nEND\\nMEX\\n")
            for layer in tf.read_codev_coating(name).layers:
                print("n", layer.index.n, layer.thickness, "nm", "locked" if layer.locked else "")
        """
        with worded(Words("readCodevCoating", "read_codev_coating")):
            return codev_coating_file(self._calls.readCodevCoating(path))

    def close(self):
        """Ends the TFStudio serving this program, after stopping a run it
        is making. Designs from it cannot compute after this.

        Example::

            import tfstudio

            tf = tfstudio.TFStudio()
            print(tf.info["version"])
            tf.close()
        """
        self._calls.close()

    def __repr__(self):
        return "<TFStudio {}{}>".format(self.info.get("version"), ", live" if self.info.get("live") else "")
