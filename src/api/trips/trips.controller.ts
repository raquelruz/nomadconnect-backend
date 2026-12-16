import { Request, Response } from "express";
import { Trip } from "./trips.model.js";
import { Itinerary } from "../itinerary/itinerary.model.js";
import { Day } from "../days/days.model.js";
import { Activity } from "../activity/activity.model.js";
import { Comment } from "../comments/comments.model.js";
import { Task } from "../tasks/tasks.model.js";
import { Notification } from "../notifications/notifications.model.js";
import { sendError, sendSuccess } from "../../utils/response.utils.js";
import { User } from "../users/users.model.js";
import { getBlockedRelationIds } from "../../utils/blocks.utils.js";

export const getTrips = async (req: Request, res: Response) => {
    try {
        const { search, date } = req.query;
        const userId = (req as any).user?._id || (req as any).user?.id;

        const filter: any = {
            visibility: "public",
        };

        if (userId) {
            const excludedOwnerIds = await getBlockedRelationIds(userId.toString());
            if (excludedOwnerIds.length > 0) {
                filter.owner = { $nin: excludedOwnerIds };
            }
        }

        if (typeof search === "string" && search.trim() !== "") {
            filter.$or = [
                { city: { $regex: search, $options: "i" } },
                { country: { $regex: search, $options: "i" } },
                { title: { $regex: search, $options: "i" } },
            ];
        }

        if (date && typeof date === "string" && date !== "undefined") {
            const d = new Date(date);
            if (!isNaN(d.getTime())) {
                filter.startDate = { $lte: d };
                filter.endDate = { $gte: d };
            }
        }

        const trips = await Trip.find(filter).populate("owner", "username avatar name surname");

        return sendSuccess(res, trips);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getTripsByUser = async (req: Request, res: Response) => {
    try {
        const { userId } = req.params;
        const trips = await Trip.find({ owner: userId, visibility: "public" })
            .populate("owner", "username avatar name surname")
            .populate("itinerary", "title description")
            .populate("tasks", "title isCompleted assignedTo")
            .populate("comments", "author text");

        return sendSuccess(res, trips);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getMyTrips = async (req: Request, res: Response) => {
    try {
        const { userId } = req.params;

        const trips = await Trip.find({
            $or: [{ owner: userId }, { members: userId }],
        })
            .populate("owner", "username avatar name surname")
            .populate("members", "username avatar name surname")
            .populate("tasks", "title isCompleted assignedTo")
            .populate("comments", "author text");

        return sendSuccess(res, trips);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getOneTrip = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const trip = await Trip.findById(id)
            .populate("owner", "username avatar name surname")
            .populate("members", "username avatar name surname")
            .populate({
                path: "itineraries",
                populate: {
                    path: "days",
                    options: {
                        sort: { date: 1 },
                    },
                    populate: {
                        path: "activities",
                        options: {
                            sort: { time: 1 },
                        },
                        populate: {
                            path: "createdBy",
                            select: "username avatar"
                        }
                    }
                },
            })
            .populate("tasks", "title isCompleted assignedTo")
            .populate("comments", "author text");

        if (!trip) {
            return sendError(res, "Trip no encontrado", 404);
        }

        return sendSuccess(res, trip);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getLikedTrips = async (req: Request, res: Response) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        const trips = await Trip.find({ _id: { $in: user.likedTrips || [] } }).populate(
            "owner",
            "username avatar name surname"
        );

        return sendSuccess(res, trips);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const createTrip = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?._id || (req as any).user?.id;

        if (!userId) {
            return sendError(res, "No se ha podido identificar quién organiza este viaje", 401);
        }

        const tripData = {
            ...req.body,
            owner: userId,
            image: req.file?.path || null, // ← Guarda la URL de Cloudinary
        };

        const newTrip = await Trip.create(tripData);

        return sendSuccess(res, newTrip, "Viaje creado", 201);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

// Sube la imagen del viaje a Cloudinary (vía Multer) y guarda su URL.
export const updateTripImage = async (req: Request, res: Response) => {
    try {
        if (!req.file) {
            return sendError(res, "No se ha enviado ninguna imagen", 400);
        }

        const { id } = req.params;
        // req.file.path es la URL pública que devuelve Cloudinary.
        const trip = await Trip.findByIdAndUpdate(id, { image: req.file.path }, { new: true });

        if (!trip) {
            return sendError(res, "Viaje no encontrado", 404);
        }

        return sendSuccess(res, trip, "Imagen actualizada");
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const toggleLikeTrip = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const userId = (req as any).user?._id || (req as any).user?.id;

        if (!userId) {
            return sendError(res, "No autorizado", 401);
        }

        const trip = await Trip.findById(id);

        if (!trip) {
            return sendError(res, "Viaje no encontrado", 404);
        }

        const user = await User.findById(userId);

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        const alreadyLiked = user.likedTrips?.some((tripId) => tripId.toString() === id);

        if (alreadyLiked) {
            await User.findByIdAndUpdate(userId, { $pull: { likedTrips: id } });
            trip.likesCount = Math.max(0, (trip.likesCount || 0) - 1);
        } else {
            await User.findByIdAndUpdate(userId, { $addToSet: { likedTrips: id } });
            trip.likesCount = (trip.likesCount || 0) + 1;
        }

        await trip.save();

        return sendSuccess(res, {
            tripId: trip.id,
            likesCount: trip.likesCount,
            liked: !alreadyLiked,
        });
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const editTrip = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;

        const trip = await Trip.findByIdAndUpdate(id, req.body, {
            returnDocument: "after",
        });

        if (!trip) {
            return sendError(res, "Viaje no encontrado", 404);
        }

        // NOTIFICACIÓN: viaje completado
        if (req.body.status === "completed" && trip.members?.length) {
            const notifications = trip.members
                .filter((member) => member.toString() !== trip.owner.toString())
                .map((memberId) => ({
                    recipient: memberId,
                    sender: trip.owner,
                    type: "trip_completed",
                    targetModel: "trips",
                    targetId: trip._id,
                    message: "¡Se ha completado un viaje en el que participas!",
                    isRead: false,
                }));

            if (notifications.length) {
                await Notification.insertMany(notifications);
            }
        }

        return sendSuccess(res, trip);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const deleteTrip = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const trip = await Trip.findByIdAndDelete(id);

        if (!trip) {
            return sendError(res, "Viaje no encontrado", 404);
        }

        await Itinerary.deleteMany({ tripId: id });
        await Day.deleteMany({ tripId: id });
        await Activity.deleteMany({ tripId: id });
        await Task.deleteMany({ tripId: id });
        await Comment.deleteMany({ targetId: id });

        return sendSuccess(res, trip);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};
