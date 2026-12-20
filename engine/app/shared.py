"""Optional storage shared by every running copy of the engine (Vercel Blob).

Online, requests can land on different copies of the engine, which share neither memory nor disk. The day's weather and
every finished plan are kept here, so each copy knows the same plans and a question already answered is not solved again.
Locally neither BLOB_STORE_ID nor BLOB_READ_WRITE_TOKEN is set and nothing in this file is used.
"""
import json, logging

log = logging.getLogger("airbridge")


class Shared:
    def get(self, name):
        from vercel.blob import sync as blob
        try:
            return json.loads(blob.get_blob(name, access="private").body)
        except blob.BlobNotFoundError:
            return None
        except Exception as exc:  # storage trouble costs a new solve, never the answer
            log.warning("shared storage: could not read %s: %s: %s", name, type(exc).__name__, exc)
            return None

    def publish(self, name, value):
        """Stores value unless another copy already did; returns the version everybody will see."""
        from vercel.blob import sync as blob
        try:
            blob.put_blob(name, json.dumps(value).encode(), access="private", content_type="application/json")
            return value
        except Exception as exc:
            existing = self.get(name)
            if existing is None:
                log.warning("shared storage: could not write %s: %s: %s", name, type(exc).__name__, exc)
            return existing if existing is not None else value
