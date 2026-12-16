import { Request, Response } from "express";
import { v2 as cloudinary } from "cloudinary";
import { User } from "./users.model.js";
import { Trip } from "../trips/trips.model.js";
import { Task } from "../tasks/tasks.model.js";
import { Comment } from "../comments/comments.model.js";
import { sendError, sendSuccess } from "../../utils/response.utils.js";
import { AuthRequest } from "../auth/auth.types.js";
import { pick } from "../../utils/pick.utils.js";

const PROFILE_FIELDS = ["name", "surname", "username", "bio", "languages", "isPublic"] as const;

export const getAllUsers = async (req: Request, res: Response) => {
    try {
        const users = await User.find().select("name username email");

        return sendSuccess(res, users);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getOneUser = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const user = await User.findById(id);

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        return sendSuccess(res, user);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const getBlockedUsers = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?._id || (req as any).user?.id;

        if (!userId) {
            return sendError(res, "No autorizado", 401);
        }

        const user = await User.findById(userId)
            .select("blockedUsers")
            .populate("blockedUsers", "username name surname avatar");

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        return sendSuccess(res, user.blockedUsers);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const blockUser = async (req: Request, res: Response) => {
    try {
        const blockerId = (req as any).user?._id || (req as any).user?.id;
        const blockedId = req.params.id;

        if (!blockerId) {
            return sendError(res, "No autorizado", 401);
        }

        if (blockerId === blockedId) {
            return sendError(res, "No puedes bloquearte a ti mismo", 400);
        }

        const userToBlock = await User.findById(blockedId);

        if (!userToBlock) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        const user = await User.findByIdAndUpdate(blockerId, { $addToSet: { blockedUsers: blockedId } }, { new: true });

        return sendSuccess(res, user?.blockedUsers, "Usuario bloqueado");
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const editUser = async (req: AuthRequest, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) return sendError(res, "No autorizado", 401);

        const isAdmin = authUser.role === "admin";
        const targetId = isAdmin ? req.params.id : String(authUser.id);

        const updates = pick(req.body ?? {}, PROFILE_FIELDS);

        if (Object.keys(updates).length === 0) {
            return sendError(res, "No hay campos válidos para actualizar", 400);
        }

        const user = await User.findByIdAndUpdate(
            targetId,
            { $set: updates },
            { new: true, runValidators: true }
        );

        if (!user) return sendError(res, "Usuario no encontrado", 404);

        return sendSuccess(res, user);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const updateAvatar = async (req: Request, res: Response) => {
    try {
        if (!req.file) {
            return sendError(res, "No se ha enviado ninguna imagen", 400);
        }

        const userId = (req as any).user?._id || (req as any).user?.id;

        if (!userId) {
            return sendError(res, "No autorizado", 401);
        }

        const user = await User.findByIdAndUpdate(
            userId,
            { avatar: req.file.path },
            {
                returnDocument: "after",
            }
        );

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        return sendSuccess(res, user, "Avatar actualizado");
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

// Extrae el public_id de Cloudinary a partir de la URL guardada en `avatar`.
// Ej: https://res.cloudinary.com/<cloud>/image/upload/v169.../nomadconnect/avatars/abc123.jpg
//     -> nomadconnect/avatars/abc123
const extractCloudinaryPublicId = (url: string): string | null => {
    const match = url.match(/\/upload\/(?:v\d+\/)?(.+)\.[a-zA-Z0-9]+$/);
    return match ? match[1] : null;
};

export const deleteAvatar = async (req: Request, res: Response) => {
    try {
        const userId = (req as any).user?._id || (req as any).user?.id;

        if (!userId) {
            return sendError(res, "No autorizado", 401);
        }

        const user = await User.findById(userId);

        if (!user) {
            return sendError(res, "Usuario no encontrado", 404);
        }

        if (!user.avatar) {
            return sendError(res, "El usuario no tiene avatar", 400);
        }

        const publicId = extractCloudinaryPublicId(user.avatar);

        if (publicId) {
            try {
                await cloudinary.uploader.destroy(publicId);
            } catch (cloudinaryError) {
                // No bloqueamos el borrado en BD si Cloudinary falla (ej. archivo ya no existe)
                console.error("Error borrando avatar en Cloudinary:", cloudinaryError);
            }
        }

        user.avatar = undefined;
        await user.save();

        return sendSuccess(res, user, "Avatar eliminado");
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const deleteUser = async (req: AuthRequest, res: Response) => {
    try {
        const authUser = req.user;
        if (!authUser) return sendError(res, "No autorizado", 401);

        const { id } = req.params;
        const isAdmin = authUser.role === "admin";
        const isOwner = String(authUser.id) === id;

        if (!isAdmin && !isOwner) {
            return sendError(res, "No tienes permisos para eliminar este usuario", 403);
        }

        const user = await User.findByIdAndDelete(id);

        // Cascade
        const userTrips = await Trip.find({ owner: id }).select("_id");
        const tripIds = userTrips.map((trip) => trip._id);

        await Task.deleteMany({ tripId: { $in: tripIds } });
        await Comment.deleteMany({ tripId: { $in: tripIds } });

        return sendSuccess(res, user);
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};

export const unblockUser = async (req: Request, res: Response) => {
    try {
        const blockerId = (req as any).user?._id || (req as any).user?.id;
        const blockedId = req.params.id;

        if (!blockerId) {
            return sendError(res, "No autorizado", 401);
        }

        const user = await User.findByIdAndUpdate(blockerId, { $pull: { blockedUsers: blockedId } }, { new: true });

        return sendSuccess(res, user?.blockedUsers, "Usuario desbloqueado");
    } catch (error) {
        return sendError(res, (error as Error).message, 500);
    }
};
